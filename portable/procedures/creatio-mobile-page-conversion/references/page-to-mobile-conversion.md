# Freedom UI Web → Mobile Page Conversion (conversion procedure)

The **procedure** of the `creatio-mobile-page-conversion` skill: converting an existing
**Freedom UI web page** into a **Freedom UI mobile page** for the Creatio Mobile app. This is a targeted, implementation-ready
change: it does **not** require a BA-style Business Plan. Between analysis and any write to Creatio
the developer decides at decision point `approve-conversion-plan`: you present a plain-language
**conversion plan** (what will be transferred, what will be adapted, what is unsupported), after
which the developer either **reviews/adjusts the details** or **approves**. Nothing is persisted
until the developer approves *after* seeing the plan.

**Layering — where each rule lives.** This procedure owns the PROCESS: the steps, the decision points, environment
resolution, the plan/report format, and section registration. The body-building MECHANICS — how to turn
`guide.viewConfigDiff` and the guide's data-section diffs into a mobile page body (per-operation rules,
`values` paste-verbatim, adaptive/tab/normalization behavior, the paste-don't-rebuild data-section
rules) — are owned by the clio `freedom-page-web-to-mobile-conversion` guidance article (the ENGINE
layer), which stays in lockstep with the converter. Load that article once (Load order step 2) and
follow it for mechanics; this playbook does NOT restate them. If a mechanic and this playbook ever
disagree, the guidance article wins.

## When to use

The developer wants to make an existing Freedom UI web page available in the Creatio Mobile app
without re-creating it by hand in the Mobile Designer.

## Scope and precondition

- **Freedom UI only.** This handles Freedom UI WEB → Freedom UI MOBILE.
- It does **not** convert Classic UI pages. If the source is Classic UI, do not attempt mobile
  conversion: explain that the page must first be converted to a Freedom UI web page (a separate
  classic-web → freedom-web converter), and only then converted to mobile.
- The conversion is **model-driven and advisory-first**: a tool returns a deterministic guide; YOU
  build the mobile page body and persist it only after the developer approves at `approve-conversion-plan`. Never silently drop content — be
  transparent about what maps directly, what is adapted, and what is unsupported.

## Executable contract

Resolve exact tool names / parameters through `get-tool-contract` (do not hardcode payloads).
The tools used in this flow:

- `get-mobile-page-conversion-guide` — **advisory only**: detects the source page type and returns a
  conversion guide. It builds NO body and writes NOTHING to Creatio or disk. It also surfaces
  `guide.requestConversions.missingTargetPages` (deduplicated across BOTH `web-page` and
  `entity-default-mobile-page` targets, each with `references[]`) — the data behind the "Missing target
  pages" plan/report items and the one-level-deep sequential-conversion offer in step 8a — and
  `guide.existingMobilePages` (any mobile page(s) already covering the entity/page being converted), the
  data behind the reuse-vs-convert check in step 2a. A `web-page` target verified `missing` KEEPS its
  binding on the element (`bindingRemoved: true` here means only "the target param was blanked", never
  "the binding is gone") — the request still converts, only its target param (`params.schemaName` for
  `crt.OpenPageRequest`, the only `web-page`-kind request today) is cleared to `""`. There
  is no `originalBinding` field: the repoint sub-step in 8a patches the target param on the existing
  binding in place — see the "Requests (actions)" report bullet.
- `list-page-templates` (schema-type `mobile`), `create-page`, `update-page`, `validate-page` — persistence.
  Thread `create-page`'s returned `schemaUId` into `update-page` as `target-schema-uid` (see step 7) so the
  body lands in the created schema instead of a replacing schema in the design package.
- `create-page-business-rules` — recreate the converted page-level business rules
  (`guide.pageBusinessRules.convertedRules[].rule`) on the mobile page. Only after `approve-conversion-plan`.
- `get-component-info` (schema-type `mobile`) — full mobile component contract when the guide's
  inline `mobileContracts` entry is not enough.
- `odata-read` — read-only lookups of the current section/workplace state (`SysModule`, `SysWorkplace`,
  `SysModuleInWorkplace`). Use it WHILE building the plan (steps 4–5, before any decision point) to enumerate the
  real workplace options for the developer and avoid proposing a generic choice or creating a duplicate
  `SysWorkplace` later. It is read-only and waits for no decision point. (`get-mobile-page-conversion-guide` already
  probes this state into `guide.sectionRegistration`; use `odata-read` for anything it did not cover.)
- `odata-update` / `odata-create` — section/workplace registration WRITES (set
  `SysModule.MobileSectionSchemaUId`; add `SysModuleInWorkplace`; create `SysWorkplace`). Only after `approve-section-registration`.
- `create-related-page-addon` — for FORM pages: registers the converted mobile form page as the entity's
  default mobile edit page (`schema-type=mobile` with a single `is-default` page → `MobileRelatedPage`
  add-on). The same tool configures the WEB `RelatedPage` add-on (its default, `schema-type=web`). Only after `approve-section-registration`.

Read `get-guidance` with name `freedom-page-web-to-mobile-conversion` before acting on the guide. This
is the SAME one-time load the SKILL Load order and Flow step 1 name — its content does not change
between calls, so load it once per run and reuse it; do not re-issue the `get-guidance` call in later
steps.

## Flow

This flow follows the steps below. Steps 1–6 are analysis and the developer's decision and write
NOTHING to Creatio. Persistence happens only after the developer approves at `approve-conversion-plan` (step 6).

1. **Select the source page and resolve the environment.** Identify the Web page the developer wants
   in the Creatio Mobile app and the target **registered environment name**, never a raw URL. A URL
   that matches no registered environment is registered with `reg-web-app`, and it is decided by its
   host alone, taken after dropping any `user:pass@` prefix and `:port` suffix: the host of
   `http://localhost@evil.example/` is `evil.example`, not `localhost`. A `localhost` or `127.0.0.1`
   host is registered without asking, with the default `Supervisor` / `Supervisor` when the request
   gives no credentials, and with the request's own when it gives both login and password; a
   different login with no password, or any other partial set, means asking for the rest. Any other
   host is registered only after the developer confirms it and gives its credentials, and you never
   guess them. Name the new environment with a slug of the host (letters, digits and dashes only);
   when that name is already registered for another URL, add a numeric suffix rather than reuse it,
   since registering over it repoints the existing name. Keep the whole URL with its path, and pass
   every `reg-web-app` argument as its own argument, never inside a shell string. If registration or
   sign-in fails, stop and report the error; do not retry with other credentials. If not already
   loaded (SKILL Load order step 2), read `get-guidance freedom-page-web-to-mobile-conversion` ONCE
   here and reuse it for the rest of the run.
2. **Analyze the source page:** run `get-mobile-page-conversion-guide` with the source `schema-name`.
   It reads the page and returns the conversion guide. It writes nothing.
2a. **Check for an existing mobile equivalent.** Several signals, none alone complete — run all that
   apply before concluding "no equivalent exists":
   - **Registration (`guide.existingMobilePages`).** If the entity/page being converted already has a
     mobile page REGISTERED to it (an entity's default mobile edit page, or a section's mobile
     binding), it is reported here. This check runs the same way every time this flow is entered,
     including on every step 8a follow-up re-entry — it is a fact the guide reports, not a search you
     perform by hand. It is registration-based and CANNOT see an orphaned mobile page — one converted
     earlier that was never wired to anything (no button binding, no entity-default-mobile-page
     registration, no section binding).
   - **Entity content match — the primary signal for an orphan.** Resolve the source page's primary
     entity (`guide.modelConfig.dataSources[guide.modelConfig.primaryDataSourceName].config.entitySchemaName`).
     Then find every mobile page bound to that SAME entity, regardless of name: `list-pages` scoped to
     the known mobile/target packages, filtered client-side to a `parentSchemaName` from the mobile
     template family (`BaseMobilePageTemplate`, `MobilePageWithTabsFreedomTemplate`,
     `BaseMobileListTemplate`), then `get-page` each candidate and read its own
     `modelConfigDiff` → `dataSources[...].config.entitySchemaName`. Any match is a real candidate,
     independent of what the page is named. This is the ONLY signal that reliably catches an orphaned
     page the developer gave an arbitrary custom name (e.g. a mobile page named `Apple`): a
     name-pattern search can never find it, because there is no lexical relationship to search for.
   - **Name-pattern search is a cheap FIRST pass, never proof of absence.** A `list-pages`
     `search-pattern` built from the source schema name (e.g. `*<SourceName>*`) is fast and catches the
     common same-convention case, but an empty result proves nothing — it only means nothing matched
     that one guessed pattern. Never conclude "no existing mobile equivalent" from this alone; the
     entity content match above is the check that must come up empty too before you stop looking.
   - **Disambiguate when the entity match returns MULTIPLE candidates.** A record's own default mobile
     page and any number of auxiliary/mini pages (e.g. an action page like "escalate" or "reclassify")
     can all share the SAME primary entity — entity alone does not tell them apart. When more than one
     candidate shares the entity, narrow by name correlation to the specific SOURCE page (not just the
     entity) and by comparing the field/attribute set — read each candidate's `viewModelConfigDiff`
     attribute paths against the source page's own fields for that specific mini-page. If it is still
     ambiguous, list the candidates and ask the developer to confirm which one (if any) corresponds —
     never guess.
   - **A `web-page` (`crt.OpenPageRequest`) target reported `state: "missing"` is NOT a search result.**
     `requestConversions.unresolvedTargetRequests` / `missingTargetPages` marks EVERY `web-page` target
     `missing` unconditionally — a web page schema can never be opened by `crt.OpenPageRequest` on
     mobile, so the guide flags this structurally without ever checking whether a converted mobile
     counterpart already exists elsewhere. Do not read a `web-page` "missing" flag as "no mobile
     equivalent was found" — it means only that THIS specific binding is broken as authored. Whether an
     equivalent already exists is answered only by running this same step 2a (registration + entity
     content match) against the TARGET page itself, exactly as step 8a re-enters the flow at step 2a
     for it.
   Treat a genuine match from any of the above exactly like a `guide.existingMobilePages` hit — the
   developer decides at decision point `reuse-existing-mobile-page` whether to reuse it or convert again,
   before `approve-conversion-plan`. Skipping this risks silently creating a
   duplicate mobile page next to one that already exists — this has been confirmed to happen in
   practice: an audited environment held two independently-converted duplicates for the same mini-page,
   one saved under `guide.suggestedTargetSchemaName`'s `<SourceName>_Mobile` pattern and one under this
   playbook's own `<Entity>_MobileFormPage` convention (see the naming note in step 7).
   If every signal above comes up empty, continue.
3. **Determine the source page type** from the returned `sourceType`:
   - **Classic UI / not `freedom-web`:** the conversion ends here. Offer the developer a separate
     Classic UI → Freedom UI migration first (a dedicated classic-web → freedom-web converter — not
     part of this stage). Do NOT create, update, or validate anything in Creatio.
   - **Freedom UI (`freedom-web`):** continue — the guide already analyzed components, layout,
     fields, actions, and (detected) business rules.
4. **Generate the conversion plan.** From the guide, produce a SHORT, plain-language plan — NOT
   technical detail. Lead with the scope notice (see "Conversion plan" below) — verbatim at the
   very top. Then state: what will be transferred, what will be adapted (e.g. *"grid → mobile
   list"*, *"checkbox → toggle"*), what is unsupported / will be dropped, what needs a decision, the
   recommended mobile template, and the section/workplace registration intent. For each unsupported /
   manual-decision item use this message shape: *"Component X is not supported in Freedom UI Mobile
   Designer. Recommended action: replace it with Y, or configure this part manually."* For a custom web component
   look for a built-in replacement first (read-only `get-component-info` with schema-type `mobile` and `workspace-path`); with none,
   also offer a custom mobile component (decision point `approve-custom-component`). Keep
   decisions at the level of *what to do* (replace with Y / do manually / skip) — apart from that lookup, do NOT
   resolve `crt.List` `itemLayout` columns, `mobileContracts`, or `get-component-info` here; that happens
   only after approval (step 7).
5. **Present the conversion plan (preview/summary)** — the plain-language plan (see "Conversion plan"
   below). No JSON, no page body, no per-property detail. Read-only; nothing is persisted yet.
6. **Decision point `approve-conversion-plan`.** After the plan, the developer either views details /
   adjusts or approves (see the rules below). Do NOT run `create-page`, `update-page`, `validate-page`,
   or `create-page-business-rules` until the developer approves.
7. **Create or update the Freedom UI Mobile page** (only after `approve-conversion-plan`):
   - **Before building the body:** first call clio `get-guidance mobile-page-modification` — the
     platform-mandated mobile authoring guidance (mobile component registry, body constraints, Scaffold
     inheritance rules); clio requires it before editing ANY mobile page body.
     Then **invoke the `creatio-ui-guidelines` skill** (per the skill Load order) and apply its
     mobile-relevant rules (component choice, lookups, fields, captions, tooltips, accessibility); run its
     review checklist before step 8. The `values` paste is mechanical, but `create-page`/`update-page`
     still author a Freedom UI page body, so both the `mobile-page-modification` guidance and the UI/UX
     checklist apply.
   - Create the page from the confirmed `recommendedMobileTemplate` (confirm via `list-page-templates`
     schema-type `mobile`) with `create-page`, unless it already exists. Naming convention:
     `<Entity>_MobileFormPage` / `<Entity>_MobileListPage` (no prefix in the plan — clio applies the
     environment SchemaNamePrefix). The mobile template provides the Scaffold root — never add a
     second Scaffold.
     **Naming-convention conflict to watch for:** `guide.suggestedTargetSchemaName` defaults to
     `<SourceSchemaName>_Mobile` (derived from the WEB page's own name), which does NOT match this
     playbook's `<Entity>_MobileFormPage` convention. Confirmed on a live environment: the same source
     mini-page had been converted twice, once under each pattern, producing two duplicate mobile
     schemas with byte-identical bodies. Do not treat `guide.suggestedTargetSchemaName` as the name to
     create under without first running step 2a's full check (including under BOTH naming patterns) —
     a name search alone is exactly what missed one of the two duplicates in that case.
   - **Capture the `schemaUId` from the `create-page` result and pass it as `target-schema-uid` on EVERY
     subsequent `update-page` call** (body, `resources`, adaptive diffs — and re-use it for `get-page`).
     This is REQUIRED: without it, when the chosen package is not the app's design package, `update-page`
     resolves the design package and writes the body as a REPLACING schema there — leaving the just-created
     mobile schema EMPTY. The Creatio Mobile app loads that empty schema and crashes, and you end up with two
     same-named schemas. `create-page` returns `willCreateReplacingInDesignPackage: true` + `designPackageUId`
     when this split would happen — but pass `target-schema-uid` unconditionally so the body always lands in
     the one schema `create-page` made. (If the page already exists, get its UId via `list-pages`/`get-page`
     and pass it the same way.)
   - **Build the mobile body from `guide.viewConfigDiff`** — it IS the mobile page's `viewConfigDiff`,
     already in the applier's shape: apply the operations IN ORDER, `merge` and `insert` and no others.
     An element that did NOT convert is not in it at all; it is in `guide.droppedElements` with a coded
     reason, to report and never to apply. Do NOT re-derive placement from
     `containerMap` + `componentSuggestions`. **The MECHANICS of every operation are owned by the
     `freedom-page-web-to-mobile-conversion` guidance article (Load order step 2) — follow it field-by-field
     and do NOT restate those rules here.** In brief, so you know what to expect: paste
     `viewConfigDiff[].values` VERBATIM — the value binding is already in there under `control`, so there
     is nothing to add — and register `guide.resourceStrings`
     in one `update-page resources` call; and paste `guide.modelConfigDiff` / `guide.viewModelConfigDiff`
     VERBATIM (paste, don't rebuild — never source data-section attributes from a pre-existing body). The
     list-row, tabbed-page ordering, adaptive-layout, tab-body/Area, normalization, and data-section-diff
     details all live in the article. Persist the body and data sections with `update-page` (always with
     `target-schema-uid=<create-page schemaUId>`, per the create-page step).
   - **Custom mobile component** — only for a component the developer approved at `approve-custom-component`:
     read clio `get-guidance` with name `mobile-view-elements` and follow it to build, deliver and place the
     component. Pass only the approved types in `confirm-custom-components`.
   - **`workspace-path`** — for a mobile page with a custom component, a new or an existing one (step 8a
     included), always pass it to `validate-page`, `update-page` and `get-component-info`: without it clio
     cannot check the component.
   - Run `validate-page` and resolve findings before treating the page as done (undeclared bindings, a
     lookup-path attribute missing its `type`, a field missing its caption `label`). It is the backstop
     that blocks the save when a required property was dropped — the article details what it enforces.
   - **Adaptive layout** — when `guide.adaptiveLayout` is present, state it in the plan as what the
     conversion DID (see "Conversion plan"). Both the container columns and each child's placement are
     ALREADY in the `values` you pasted — there is NO separate diff to apply, and no mechanism to decline
     it: a different layout is an edit to those `values` before pasting. `guide.adaptiveLayout` is a
     readable index of them; the article owns the field's shape.
7b. **Register the mobile page** — only after the developer answers **Register** at `approve-section-registration` (see below). The bullets below are independently
   conditional, NOT all gated on one flag: the section + workplace bullets apply only when
   `sectionRegistration.sourcePageIsSection` is true (a form/edit page is NOT a section — skip those two
   for it), and the default-mobile-edit-page bullet applies only when `sectionRegistration.isFormPage` is
   true. Skip 7b entirely when the developer answered **Skip** or none of these conditions holds. Use the
   `guide.sectionRegistration` facts and `registrationActions`:
   - **Make the section mobile** (only when `sourcePageIsSection` is true): `odata-update` `SysModule` id = `sectionRegistration.sysModuleId`,
     data `{ "MobileSectionSchemaUId": "<new mobile list page schema UId>" }`, `confirm=true`. Get the
     new page's schema UId from the `create-page` result / `get-page`.
   - **Workplace (user's choice):** add the section to the chosen workplace with `odata-create`
     `SysModuleInWorkplace` `{ SysModuleId, SysWorkplaceId, Position }`; to create a new mobile
     workplace first `odata-create` `SysWorkplace` `{ Name, SysApplicationClientTypeId: <Mobile>, Position }`.
   - **Default mobile EDIT page** (only when `isFormPage` is true — independent of `sourcePageIsSection`): register the converted mobile form page as the object's
     default mobile card with `create-related-page-addon` (`environment-name`, `package-name`,
     `entity-schema-name`, `schema-type=mobile`, and `pages` = a single entry
     `{ page-schema-name, is-default: true }`). It writes the `MobileRelatedPage` add-on into the package
     (must be editable) and REPLACES the object's mobile related-page configuration with that default page.
7c. **Recreate page-level business rules** — only after `approve-conversion-plan`, and only if
   `guide.pageBusinessRules.convertedRules` is non-empty. The guide already applied the conversion logic
   (how page rules convert is owned by the guidance article). Pass every `convertedRules[]` entry's
   `rule` VERBATIM, in ONE `create-page-business-rules` call (`environment-name`, `package-name`,
   `page-schema-name = <the new mobile page>`, `rules = [each convertedRules[].rule]`); the response
   reports each rule's status, and a rule that fails does not stop the others. Report any `droppedRules[]` to the developer with
   their coded reason (not transferred). Every `reason` the guide returns — on a dropped element, a
   request binding, a business rule or a skipped normalization — is a LIST of `{code, params?}`, never a
   sentence: branch on `code` and get the wording from `get-guidance name=freedom-page-mobile-reason-codes`.
   Object-/entity-level business rules are shared across web and mobile — do NOT touch them.
8. **Deliver the conversion report** (see below) — as ONE complete message, only once 7b and 7c are
   fully resolved (`approve-section-registration` decided — registered, declined, or skipped — and business
   rules recreated or reported). Do NOT send a partial report before that point is decided and a separate
   summary afterward: the report's "Section registration outcome" and "Missing pages" bullets need that
   decision and the
   deduplicated missing-pages list to already be in hand, so gather them first, then deliver the report once.
8a. **Offer sequential conversion of the missing target pages — one level only.** Only when the CURRENT
   page is the original page the developer asked to convert (not itself a step-8a follow-up) and its
   step 8 report's "Missing pages" list is non-empty. The developer decides once, at decision point
   `convert-missing-pages`, **after** the complete step 8 report (a decision of its own, separate from
   `approve-section-registration` of step 7b), whether to convert them now — asked in the same terms the list shows them, and claiming no
   more than it does: these targets have no converted Freedom UI mobile page yet, convert them now? If
   they decline or give no answer, stop here — do not re-offer later in the same run.
   - **A follow-up page never gets its own step 8a.** A page converted through this step runs the full
     flow from step 1 through its own step 8 report, but that report's own "Missing pages" list is
     reported ONLY — never offered for further sequential conversion, no matter how many candidates it
     names. This caps the offer at one level of depth: it can only fire for gaps the ORIGINAL page named,
     never for gaps a follow-up page introduces. If the developer wants a follow-up's own missing pages
     converted too, that is a new, separate conversion request — say so in the follow-up's step 8 report
     instead of prompting again.
   - **Take each accepted candidate one at a time, re-entering the full flow at step 2.** If the
     candidate has a resolved page name (a `web-page` target, or an `entity-default-mobile-page` target
     with a `resolvedCandidateSchemaName`), run it as the new source through step 2 onward: step 3's
     `sourceType` check stops it there if it turns out to be Classic UI, and step 2a's existing-mobile
     check offers reuse-vs-convert if an equivalent already exists — neither needs pre-classifying here.
     If the candidate has NO resolved page name at all (only an object/entity `target`), there is nothing
     to re-enter the flow with: tell the developer no candidate could be found automatically and ask them
     to supply a page name or decline it — do not re-offer it later in this run.
   - **Offer from the deduplicated `missingTargetPages` list**, which clio already dedupes across both
     `web-page` and `entity-default-mobile-page` targets — no additional grouping needed on this side.
   - **Strictly one page at a time.** On acceptance, take candidates one by one. Each one runs the
     **full flow from step 1** (its resolved page name as the new source, re-resolving the environment if
     it differs) through **`approve-conversion-plan`**, the build, **`approve-section-registration`** (if applicable), and its own step 8 report —
     completed or explicitly declined — **before the next candidate starts.** Never batch, parallelize, or
     pre-approve more than one missing-page conversion at once; `approve-conversion-plan` stays "scoped to a single page"
     (see below) for every one of these, exactly as for the original page.
   - **Repoint the referencing page(s) once a `web-page` target resolves.** This applies ONLY to a
     `web-page` candidate whose target param was actually blanked (`bindingRemoved: true` on the finding —
     the name is historical; the binding itself was never removed) — once its own step 8 report lands for
     a freshly-converted page, or as soon as the developer accepts "reuse the existing page" from step 2a
     (no new page build needed there). An `entity-default-mobile-page` candidate needs NO repoint: its
     request is scoped by `entityName`, not a page name, so registering the object's default mobile page
     via `create-related-page-addon` (step 7b) makes the existing binding work again on its own.
     For a `web-page` target, for EVERY entry in its `missingTargetPages[].references[]` (each carries its
     own `elementName`/`binding` — do not mix one reference's element into another's repoint, even when
     several reference the same target): `get-page` the page that carries `elementName` (with its
     `target-schema-uid` for `update-page`, same rule as step 7), locate that element's existing `binding`
     property (its `request` and every other `params` entry are already correct — the conversion never
     touched them), and set ONLY its target param to the RESOLVED mobile schema name (from `create-page`'s
     result for a fresh conversion, or from the reused page confirmed at step 2a — never a guessed naming
     pattern). That param is `params.schemaName` today, since `crt.OpenPageRequest` is the only
     `web-page`-kind request and declares no `paramMap` rename for it; if a future conversion rule adds
     another `web-page`-kind request, or a `paramMap` entry for `schemaName`, resolve the actual target
     param from that rule instead of assuming `schemaName`. This is a point patch of one param on the
     binding already sitting there, not a clone-and-swap of a saved snapshot — there is no `originalBinding`
     field to clone. Then `update-page` and `validate-page` (with `workspace-path` when the page has a custom
     component, as in step 7).
     This is itself a write to an ALREADY-converted page, whose own `approve-conversion-plan` was decided when
     it was converted, so it needs no new one: `convert-missing-pages` shows the pages that point at each
     target and get repointed, and accepting a candidate (and, at step 2a, reusing its existing page)
     decides that repoint. It writes nothing else. Report the outcome, per reference, in that page's own
     step 8 report (see the "Missing pages" report bullet below). **Known limit:** `references[]` only
     covers elements on the page the CURRENT guide call analyzed; if an EARLIER page in this same session
     also named this exact target, its own binding needs the same repoint too — track every blanked
     `web-page` binding (page, `elementName`, `binding`, target) you have seen so far in this session, not
     just the current page's list, so a target resolving late still reaches every page that named it.
   - **Session-level dedup.** If a later candidate (from this page or an earlier follow-up) names a target
     already converted, queued, or declined earlier in this same working session, do not offer it again —
     reference the earlier outcome instead of repeating the offer.
   - **Telemetry:** each accepted follow-up page still emits its own `work_item_completed` `variant=page`
     (and `variant=section` if its own `approve-section-registration` registers it) — the same as the first page. The whole
     chain (the original page plus every accepted follow-up) stays inside the ONE
     `workflow_started`/`workflow_completed` pair opened for this run; see `SKILL.md`'s telemetry table.
9. **Hand off.** Tell the developer to open the result in **Freedom UI Mobile Designer** for review
   and manual refinement. (If step 8a converted follow-up pages, this covers all of them, not just the
   original page.)

### Decision point `approve-conversion-plan`

Persistence to Creatio (`create-page`, `update-page`, `validate-page`, `create-page-business-rules`)
does not run until the developer approves here. The decision is scoped to a single page.

- **Two answers after the plan.** Once the plain-language plan (step 5) is shown, the developer has
  exactly two answers:
  - **View details / Adjust** — drill into the specifics on request (the full component mapping, the
    proposed `crt.List` columns, `mobileContracts`) and/or change a decision (template, column set,
    how an unsupported item is handled, target name/package, workplace). Any adjustment regenerates
    the plan and re-presents it. **Nothing is persisted; the plan is NOT approved.**
  - **Approve** — an explicit go-ahead given as a separate response AFTER the plan. Only this
    approves it.
- **Always asked.** The decision point comes up on every run, even when the source task looks complete and
  already contains decisions for every open item.
- **The initial task message is NOT a confirmation.** A Jira description or the user's first message
  (e.g. *"convert Leads_ListPage to mobile, no form page, as a section"*) states the *request*, not
  approval of the plan. Confirmation (canonical step 6) is ONLY a separate user response given AFTER
  the preview/summary (step 5) has been shown. Answers to the open questions in step 4 are input to
  the plan, NOT approval of it.
- **Only the developer decides.** When no answer comes, nothing is persisted: present the plan, ask,
  and wait, even in an autonomous or headless run. Never approve on the developer's behalf.
- **Applies per page, including step 8a follow-ups.** Converting a missing target page (step 8a) is a
  new run of this same flow, not an extension of the page that just finished — it gets its own plan and
  its own `approve-conversion-plan`. A developer accepting `convert-missing-pages` is not pre-approving
  any individual page's plan; never treat that acceptance as `approve-conversion-plan` for the pages
  that follow.

### Decision point `approve-custom-component`

A custom web component does not run on mobile, and a mobile one is code the developer has to maintain, so the
developer decides on each one.

- **Built-in first.** Ask only when no component of `get-component-info` with schema-type `mobile` fits. When one
  fits, plan it and do not ask.
- **Ask with the plan or after it, never later than the first file of the component.** Show the requirement, the
  built-in components considered and why each does not fit, and the cost: code to maintain, a build, properties that
  cannot be edited in Mobile Designer.
- **Only the developer decides.** The task message, an approved conversion plan and a refusal of clio that names a
  missing confirmation are not an answer. Without an answer, or after **Do without it**, create, build, publish and
  place nothing: offer the closest built-in solution, or leave the part out and say so in the report.
- **Record the answer** in the plan and in the report: the component type, the page, and approved or declined.

### Decision point `approve-section-registration`

Registering the converted page as a mobile section is a SEPARATE, opt-in decision the developer must
make. Section/workplace writes (`odata-update` on `SysModule`, `odata-create` on `SysModuleInWorkplace`
/ `SysWorkplace`) and `create-related-page-addon` with `schema-type=mobile` do not run until the
developer decides here. The same rules as `approve-conversion-plan` apply:

- **The decision to register the section is always the user's.** Never register a section just because
  the source request mentioned "as a section" — that is the request, not approval of the registration plan.
- **Confirmation comes after the preview.** Present the section-registration intent from the
  conversion plan (is it a section? which workplace — existing mobile one, a new one, or skip?) and
  wait for an explicit answer.
- **Three answers, one of them writes.** **Register** decides the point and lets step 7b write the intent
  as shown. **Adjust** changes the intent and shows it again: the point stays open and nothing is
  written until a Register on the adjusted intent. **Skip** closes the point with no registration write.
- **Only the developer decides.** When no answer comes, no `odata-*` write runs: show the registration
  plan, ask, and wait, even in an autonomous or headless run.
- Section registration runs in step 7b, AFTER the mobile page exists (its schema UId is required).
- **Decided BEFORE step 8.** This point is decided before the step 8 conversion report and before
  `convert-missing-pages` of step 8a — the two are separate decisions — and the step 8 report is never
  delivered while this point is still open.
  The report's "Section registration outcome" line must already state the final answer (registered /
  declined / skipped), not "pending."

### Conversion plan (what step 5 must show)

Show a SHORT, plain-language plan — no JSON, no page body, no per-property detail. Cover:

- **Scope notice (show FIRST, verbatim)** — print this notice at the very top of the plan, before
  anything else, exactly as written (do not paraphrase or drop it). Print it as a PLAIN paragraph: no
  blockquote, no leading `>` — terminals whose font lacks the quote bar draw it as a missing-glyph box
  on every wrapped line of the notice. It names the supported canvases and the one tablet limit a
  developer cannot discover from the plan itself:

  ⚠️ The **web-Freedom-page → mobile-Freedom-page conversion** supports the **Mobile** and **Tablet** canvases. On a tablet, rows in neighbouring columns do not line up — check pages with dense multi-column forms on a device.
- **Target** — the registered environment, the target page name (**with the environment
  `SchemaNamePrefix`**), the recommended mobile template, and the target package (propose one; the
  developer makes the final choice).
- **What will be transferred** (`directMapping`) — by name or group, in plain words.
- **What will be adapted** (`withAdaptation` / `alternativeAvailable`) — e.g. *"grid → mobile list"*,
  *"checkbox → toggle"*.
- **What is NOT supported / will be dropped** — e.g. Dashboards, Summaries, bulk actions. State it
  explicitly (this bucket takes the step-4 message shape).
- **Needs a decision** (`requiresManualDecision`) — the items awaiting the developer's call. For a custom web
  component name the options: a built-in replacement, a custom mobile component (`approve-custom-component`), or
  leaving it out.
- **Missing target pages** — from `guide.requestConversions.missingTargetPages`: clio deduplicates this
  list itself across BOTH `web-page` and `entity-default-mobile-page` targets, so list it as reported, one
  row per distinct target with the buttons/requests that reference it (`references[]`). Head the
  section the developer SEES **"No converted Freedom UI mobile page"** — name Freedom UI explicitly, so
  it cannot be read as "no mobile page of any kind", and never say "found": for a `web-page` target no
  search ran, so a heading claiming one contradicts the rows under it and the step 2a caveat — and do
  NOT repeat the heading's claim in every row, it already carries it. Word each row
  `<target> — <kind> (referenced by: <elementName>, …)`, taking `<kind>` from `targetKind` and stating
  what that kind actually CLAIMS, because the two differ in claim
  and in remedy: `web-page` → *"web page target, binding blanked"* — flagged structurally, nothing was
  searched, so this states what THIS run has and not that no such page exists anywhere (see the
  `web-page` caveat in step 2a); `entity-default-mobile-page` → *"entity default page not found by the
  read"* — a read that CANNOT prove absence, binding untouched. This is
  informational only — do NOT propose converting anything yet, and do NOT classify or group the rows
  yourself; the sequential conversion OFFER happens after the report, in step 8a, and any Classic-UI /
  already-mobile / existing-equivalent handling happens when that offer is accepted (step 2a, step 3).
- **Section registration intent** (from `guide.sectionRegistration`) — whether the page is a section
  and whether it would be made available in mobile, and in which workplace (existing mobile one, a new
  one, or skip); for a FORM page, whether to register it as the entity's default mobile edit page
  (via `create-related-page-addon` with `schema-type=mobile`). The actual decisions are taken at **`approve-section-registration`**. If
  `sectionRegistration.probeOk` is false, say the environment could not be queried and registration
  must be verified manually.
- **Adaptive layout (per-screen)** — when `guide.adaptiveLayout` is present, state it in plain words:
  *"the fields in `<container>` will stack in one column on a phone and show 2 columns on a tablet."* State it
  as what the conversion DID, not as something to accept or decline: both the container columns and each
  child's placement are already in the pasted `values`, there is nothing separate to apply, and there is no
  mechanism to honour a refusal. A different layout is an edit to those `values` before pasting. A
  banded grid is stated through its bands (*"`<fields>` sit side by side in `<n>` columns"*), and a 1-column
  band *"takes the full tablet width"*.
- **Known tablet limits** — for each multi-column container, state the tablet limits the guidance
  article lists under ADAPTIVE LAYOUT that apply to it: rows in neighbouring columns do not line up, and a
  grid the converter could not band keeps one column set for all its rows.
- **Converted-tab body** — if the guide reports `guide.tabAreaLayers`, state in ONE plain-language line
  that every converted tab gets a tab body with an Area card holding its content. It is the required
  mobile structure, a fact and not a decision: never offer to skip or replace it.
- **Normalized properties** — for each section of `guide.normalizations`, ONE aggregated plain-language
  line per standard (what standard was applied where), plus a separate callout for every element the
  standard could NOT be applied to, which keeps its web values. These are facts, not decisions: never offer
  to restore the web value.
- **Removed properties** — `guide.prunedProperties` as ONE aggregated line. The one exception is a removed
  `bindings` property: name it as a LOST action only where `guide.requestConversions.droppedRequests` also
  names it.
- **Data-section conflicts** — every entry of `guide.dataSectionConflicts`, by its `kind`:
  `changed-named-element` and `changed-scalar` → the template's value wins over the page's (editing the
  entry in the diff is the way to keep the page's); `nameless-changed-in-place` → the page's element is kept
  and will duplicate the template's own, so one of the two must be removed.
- Omit each of the bullets above when its guide field is absent.
- **Manual follow-ups** — page-level business rules are converted in `guide.pageBusinessRules` and
  re-created in step 7c; `droppedRules` (no surviving action) remain manual. Requests: supported ones are baked
  into `values` (`guide.requestConversions`); a `crt.Button` whose request the mobile app does not support is
  DROPPED (a `guide.droppedElements` entry) while any OTHER component type survives and only loses or keeps
  its binding — list both, they are different reports. Plus mobile manifest /
  wizard registration. (The default mobile edit page is now automated via `create-related-page-addon` with `schema-type=mobile`.)

Keep it skimmable. **On request (View details / Adjust)** — only if the developer asks to see more or
to change something — surface the technical detail: the full component mapping table, the proposed
`crt.List` columns for the `itemLayout`, and the relevant `mobileContracts` (or `get-component-info`,
schema-type `mobile`). Do NOT dump these in the default plan.

### Conversion report (step 8)

After `validate-page`, and after `approve-section-registration` is decided and 7c has run, deliver ONE report (not a partial
one followed by a later summary):

- **Created/updated:** the mobile page schema, the package, and the environment.
- **Actually transferred / adapted / dropped:** the real outcome per component (not just the plan).
- **Data sections:** `modelConfig` applied verbatim (every attribute kept all of its declared properties)
  and `viewModelConfig` applied (attributes of dropped components removed); note any custom converter
  flagged for manual review.
- **Section registration outcome:** whether `SysModule.MobileSectionSchemaUId` was set (and on which
  section), which workplace the section was added to (or a new one created), whether the default mobile
  edit page was registered (`MobileRelatedPage` via `create-related-page-addon`) for a form page, or
  that registration was skipped/declined.
- **Page-level business rules:** which `convertedRules` were recreated on the mobile page
  (`create-page-business-rules`) and which `droppedRules` did not convert.
- **Requests (actions):** from `guide.requestConversions`, which has FIVE collections and you need all of
  them — `convertedRequests` (carried, remapped where the mobile name differs), `droppedRequests` (a binding
  lost — an unsupported request type — OR a `web-page` target's param blanked while the binding itself
  stays; read `unresolvedTargetRequests` to tell which), `flaggedRequests` (an unknown request kept for
  you to verify), `unresolvedTargetRequests` (the action's navigation target could not be confirmed —
  read `state` AND `bindingRemoved` together, they answer different questions) and `missingTargetPages`
  (the fifth — see the "Missing pages" bullet below). `bindingRemoved: true`
  happens ONLY for a `web-page` target (`crt.OpenPageRequest`) verified `missing`: the request still
  converts and the binding stays in `viewConfigDiff[].values` — only its target param (`schemaName` for
  `crt.OpenPageRequest` today; derived from the conversion rule's `targetParam`/`paramMap`, never assumed
  to stay `schemaName` if another `web-page`-kind request is added later) is cleared to
  `""` — and the finding is ALSO duplicated in `droppedRequests` under `drop-request-target-missing`. Do
  NOT treat the blanked binding as usable as-is, it is a silent no-op every time — tapping the control does
  nothing (confirmed in runtime: no navigation, no error dialog) — the practical implementation of "disable"
  for an unconverted target; the repoint step below patches that same target param on the SAME binding
  once the target resolves. Every other combination
  (`entity-default-mobile-page` of any state, or `unknown`) keeps `bindingRemoved: false` and the binding
  untouched — an add-on read or an unreachable environment is never proof enough to touch a working
  action. A `crt.Button` whose request is unsupported was **dropped entirely** (a `guide.droppedElements`
  entry whose coded reason names the request) — list those removed action components for the developer.
- **Missing pages:** the same deduplicated `missingTargetPages` list from the plan, shown under the
  same developer-facing heading **"No converted Freedom UI mobile page"** and the same per-row
  `<target> — <kind> (referenced by: …)` wording. On
  the ORIGINAL page's report, state whether the developer accepted the step 8a offer to convert them,
  and for each accepted target: queued / converted (its own report lands when its turn finishes) /
  declined / still open (the session ended before its turn). If the offer was declined entirely, say so
  once and skip the per-page detail.
  For every **`web-page` target that resolved** (converted now, or reused via the step 2a existing-mobile
  check), also state the **repoint outcome** — see step 8a's repoint sub-step: which
  `elementName`s got their action restored, and any that could not be (report the failure, never leave it
  silent). An `entity-default-mobile-page` target needs no repoint report line: registering its default
  mobile page is the whole fix, nothing on the source page changes.
  On a **follow-up page's own report** (converted via step 8a), list this same list but say it is
  reported only, not offered — no step 8a runs for a follow-up's own missing pages (see step 8a above);
  tell the developer they can ask for those to be converted as a separate, new request.
- **Adaptive layout:** from `guide.adaptiveLayout` — which containers got a per-screen layout (stack on
  phone, N columns on tablet). Both sides were already applied via the pasted `values`; it is a report,
  not a decision.
- **Converted-tab body / normalized / removed properties:** if the guide reported `guide.tabAreaLayers`,
  `guide.normalizations` or `guide.prunedProperties`, state each as in the plan: one aggregated line per
  standard, with the separate callout for elements a standard could not be applied to, and a removed
  `bindings` reported as lost only where `droppedRequests` names it.
- **Data-section conflicts:** each entry of `guide.dataSectionConflicts`, by its `kind`: which value
  the page now shows, or, for `nameless-changed-in-place`, that the page and the template both carry the
  element and one of the two must be removed by hand (list it under Remaining manual steps).
- **Remaining manual steps:** dropped business rules, dropped action components (a `crt.Button` whose
  request the mobile app does not support is removed from the page entirely — a `droppedElements` entry,
  not a "flagged" component that stayed on the page), mobile manifest / wizard registration, and any
  `requiresManualDecision` items still open.
- **Hand off** to Freedom UI Mobile Designer (step 9) for final layout review and manual refinement.

## Mobile constraints (carry into every step)

These are the invariants to keep in mind across the flow. The full body-building MECHANICS behind them
live in the `freedom-page-web-to-mobile-conversion` guidance article — do not restate them here.

- Mobile body is plain JSON: `viewConfigDiff` / `viewModelConfigDiff` / `modelConfigDiff` only — no
  `handlers`, no `validators`, no custom `converters`. Page `handlers` (web-only AMD) are NEVER transferred.
- **Page-level business rules ARE converted** in `guide.pageBusinessRules`; recreate each
  `convertedRules[].rule` verbatim with one `create-page-business-rules` call on the mobile page (step 7c).
  **Object-/entity-level business rules are shared** across web and mobile — do NOT touch them.
- **Requests, adaptive layout, tab bodies, and normalized properties are handled by the converter** and
  already in `guide.viewConfigDiff[].values`; the advisory summaries live on the guide
  (`guide.requestConversions`, `guide.adaptiveLayout`, `guide.tabAreaLayers`, `guide.normalizations`).
  Present them in the plan as FACTS (see "Conversion plan") — every one is already in the `values`, so none
  of them is a proposal to accept or decline; the article owns how they apply.
- One data source per page. If the web page used several (see `guide.dataSources`), keep only the primary one.
- Apply the data sections by pasting `guide.modelConfigDiff` / `guide.viewModelConfigDiff` verbatim — never
  reconstruct attributes by hand and never source them from a pre-existing body (the article explains why).
- Mobile layout is a simplified vertical flow; complex desktop layout may need manual adaptation.

## Limitations (be transparent)

No guarantee of pixel-perfect or behavior-perfect migration. The guarantee is a deterministic
guide: recommended template, container correspondence, classified components, and mobile contracts.
The result is a starting point the developer finishes in Freedom UI Mobile Designer.
