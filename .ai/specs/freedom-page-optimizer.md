# Freedom UI page optimizer — design draft

Status: draft, 2026-12-01. Implementation starts from `main`; the Classic→Freedom integration branch
(`feature/ENG-106456-migration-feedback-fixes`, PR #330) is merged into it.

## Goal

A skill that helps developers improve EXISTING Freedom UI pages — any page, not only pages produced by the
Classic→Freedom migration. Three steps:

1. **Analyse** — read the page, its parent layers and the client modules it imports; produce ranked findings.
2. **Propose** — turn findings into concrete improvement proposals with a diff (or a brief for multi-artifact
   changes) and a tier.
3. **Apply** — apply the proposals the developer approved, each approved individually, with a checksum-guarded
   write cycle.

Live mode (the page read from an environment through clio) supports all three steps. Offline mode (a saved
`bundle.json` or raw `body.js`) is analysis only: a merged bundle does not map back to the editable body, so it
yields findings and briefs, never applicable diffs.

[freedom-page-optimizer-plan.md](freedom-page-optimizer-plan.md) is authoritative for tiers, approval, baselines
and the write protocol; this document summarises them.

## Decisions (Alex, 2026-12-01)

| Topic | Decision |
|---|---|
| Lint source | A shared engine extracted from the migration engine (`quality.mjs`, `nearcopy.mjs`, AST helpers, bundle readers), used by both the migration skill and the new skill. clio `validate-page` stays the save-time gate. |
| Apply scope | Mechanical, guided and structural improvements, each approved by the developer separately. Guided page apply ships in PR-E1. Structural apply comes after the clio prerequisites 0.3 and 0.8 (PR-E2) and is proposal-only until then; writes into a replacing schema come after 0.9 (PR-F). |
| Base | `main` (PR #330 merged); no work on top of the integration branch. |
| Analysis scope | Code (page + client modules) by this skill; UX/layout delegated to `creatio-ui-guidelines` by skill name. |
| AC2 scope (2026-12-08, structural briefs 2026-12-10) | Offline results and report-only results carry no before/after code: offline mode yields findings and briefs only, report-only rules have no fix recipe. A live structural finding is a brief with no before/after code until its diff is materialized against the exact live targets (PR-E2). Recorded in the AC2 of ENG-108326; the plan §0 quotes it word for word. |
| AC3 runtime-check gate (2026-12-08) | A page is written only when a runtime check is available: a form page with a runtime baseline. List pages are analysis-only until clio's `page-smoke` list-page mode ([ENG-109327](https://creatio.atlassian.net/browse/ENG-109327)); pages without a baseline stay analysis-only regardless. |

## What exists to reuse

- **Migration engine lint** (`skills/classic-to-freedom-migration/engine/quality.mjs` on `main`):
  31 rule ids in `QUALITY_RULES` (three of them re-exported from `runtime-rules.mjs`), detect-only. Imports `engine.mjs` (acorn helpers), `conventions.mjs` (`GUID_RE`, `bundleDeps`,
  `memberKey`), `nearcopy.mjs` and `runtime-rules.mjs` — never `designspec.mjs`. `runtime-rules.mjs` imports
  `engine.mjs`, `conventions.mjs` (`memberKey`) and `node:fs` / `node:path` / `node:url` to read
  `registry/platform-surface.json`, so it is shared together with that data file. Verified standalone: run with no manifest on
  1239 raw Freedom page bodies from PackageStore 7.8.0 — 0 crashes, 0 unreadable.
- **Rules only the toolkit has**: the cross-page and cross-module rules `duplicate-function-across-pages`,
  `duplicate-handler-across-pages`, `duplicate-function-across-modules`, `shared-value-in-two-modules`,
  `unused-module-export`, plus `wrapped-call-inlined` and `unused-resource-string`.
- **Page-local rules both have**: `paged-read-loop`, `unchecked-write-result`, `widget-filter-pinned-record` and
  `generated-id-not-unique` are in clio's `PageBodyAstLinter` from 8.1.0.167 and run in `validate-page`;
  `request-without-sender` too, but only in `lint-page`, which knows the page's modules. At the 8.1.0.161 analysis
  floor only the toolkit checks them. Decision 0.6 and the clio parity fixtures (plan §8) cover these five.
- **clio**: `get-page` (writes `.clio-pages/<schema>/{body.js,bundle.json,meta.json}`, keeps a checksum
  baseline, overwrites the folder), `validate-page` (`PageBodyAstLinter`: 22 rules at 8.1.0.161, 32 at 8.1.0.167;
  also lints client module bodies), `update-page` (dry-run, conflict detection, `package-choice-required`; 5 Error rules block a save),
  `get-client-unit-schema` / `update-client-unit-schema`, `get-page-hierarchy`, `page-smoke`. Minimum clio
  8.1.0.161 for analysis, 8.1.0.165 for any write (`require-checksum`) and 8.1.0.166 for module writes (plan 0.2).
- **Fix recipes**: `references/page-code-architecture.md` (migration skill) rules 1–6 are generic Freedom code
  guidance: a platform handler only routes; one handler per feature and `return next?.handle(request)`; logic
  in a `<PageSchema>Module` client module; parallel reads; writes report their outcome and `catch` keeps the
  error; batched rights reads. clio-knowledge `guidance/mcp/guides/page-schema/*` is the platform norm —
  referenced through `get-guidance`, never copied.
- **Flow template**: `creatio-mobile-page-conversion` (read existing page → analyse → gate → write).

## Shared engine extraction

Location: **A**, a neutral folder. The shared modules, the vendored parser and `registry/platform-surface.json` live in
`toolkit/engines/_page-quality/engine/` and ship as `skills/_page-quality/engine/`; the optimizer engine lives in
`toolkit/engines/page-optimizer/engine/` and ships as `skills/freedom-page-optimizer/engine/`. An engine folder is named
after the engine in the source tree and after its skill in the plugin, so a relative import between two consumers cannot
hold in both. The shared folder has the same name and depth in both trees, and every consumer imports it as
`../../_page-quality/engine/<module>.mjs`. The first version of this PR kept the modules in the migration engine folder
(**B**); the layered source tree of APD-19467 ended that option, and with it the architecture-gate exemption it needed.
The dependency/export map lives in one place, [freedom-page-optimizer-plan.md](freedom-page-optimizer-plan.md) §1.0;
the extraction steps and the CI paths are in §1.1–1.8 there.

Packaging: the skill, its engine and the shared folder are in the `app-dev` plugin; the `migration` plugin carries the
shared folder for the migration engine. `tests/test_shared_page_quality_install.py` runs both consumers from the built
plugins.

| Piece | Action |
|---|---|
| AST helpers in `engine.mjs` (`getAcornParse`, `parseDefineModule`, `parseJsExpression`, `walkAstBounded`, `staticPropKey`, `isFnNode`, `childNodesOf`, …) | Split into `ast.mjs`; Classic schema parser stays in the migration engine. |
| `nearcopy.mjs` | Re-pointed to the shared AST slice (it imports `./engine.mjs`). |
| `runtime-rules.mjs` | Shared with `quality.mjs`: re-pointed to the shared AST slice and to `memberKey` in the bundle readers; `registry/platform-surface.json` moves with it, since it reads that file relative to its own path. |
| `quality.mjs` | Positional signatures kept for the migration; a trailing options bag adds `planCodes` (the `D\d+` regex misfires on ordinary code); migration decisions stay in verify, outside lint; a `lintPage(entry, options)` adapter serves the optimizer. |
| `conventions.mjs` bundle readers (`bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, GUID index) | Split out; manifest-bound functions stay in the migration engine. |
| `codemap.mjs` | Not shared: the optimizer does not need the migration's `Page code` row, and sharing it would mean breaking both the direct `designspec.mjs` cycle and the indirect one through `reads.mjs`. |
| Module dependency closure | The migration's private `importClosure` stays as it is; the optimizer gets its own `dependencyGraph(entry, readBody)` with classified edges (static, dynamic, text-fallback, convention-only, platform) and read/missing/unreadable nodes. `walkModuleCalls` (`designspec.mjs`, regex call reachability) is extracted only as an advisory helper — it skips uncalled imports and is no proof that behaviour is preserved. |
| Vendored acorn | The whole distribution moves to the shared folder (`acorn.cjs`, `acorn-LICENSE.txt`, `provenance.json`, `verify-vendor*.mjs`) with every path consumer: `pr.yml`, `scripts/audit-vendored-acorn.mjs`, `eslint.config.mjs`, root `package.json`, `.sonarcloud.properties`, `run-infra.mjs`. |

Constraints: the migration engine goldens import by path (keep re-exports or update `run-mapper-quality.mjs`,
`run-codemap.mjs`, `run-mapper-conventions.mjs`); the migration `SKILL.md` must not grow (95 000-byte budget);
rules stay in step with clio `PageBodyAstLinter.Quality.cs`.

## Skill flow

1. **Scope** — environment, page schema name; resolve the layer chain (`get-page-hierarchy`) and which layer
   belongs to the developer's package. OOTB / foreign-package layers are read-only; a change to them means a
   replacing schema in a package the developer names (written in PR-F, after clio prerequisite 0.9; until then
   such changes stay proposals). When the developer's package already holds an editable layer of the page, a parent-layer change goes into that layer through PR-D instead, and clio refuses a create into a package that holds one. The developer approves the create separately; page-edit approvals are asked again
   against the new layer. The developer declares that layer exclusive before its create, through any compensation:
   clio's guarded delete is not atomic, and the save needs the declaration until clio's atomic conditional save.
   Each of those approvals stays pinned to the parent layer's identity and checksum, which are rechecked before the
   dry-run and before the save; a changed parent stops the write.
2. **Read** — `get-page` writes to the clio host's `.clio-pages/<schema>/` and overwrites it on the next read, so
   the skill copies `body.js`, `bundle.json` and `meta.json` into its run folder right after the read and works only
   from that copy; every client module of the dependency graph is read the same way. Proposals and approvals are
   persisted (`proposals.json`, `approvals.json`) so a run can resume.
3. **Analyse** — shared engine lint over the editable body, the parent-layer bodies from `get-page-hierarchy`
   (each finding names its layer; a layer omitted for size is re-read alone or the result is marked partial) and
   the module dependency graph of all layers (+ sibling pages when the developer asks for cross-page checks); `validate-page` on the UNMODIFIED editable body records baseline Error findings;
   UX lens via `creatio-ui-guidelines` (report-only). Runtime baselines follow the safety rules in step 5.
4. **Propose** — findings grouped into proposals, ranked by impact; each proposal names the rule, the code
   location, the recipe and its tier, and carries a before/after diff for mechanical and guided proposals in live
   mode, or a brief for structural proposals and for every proposal in offline mode (offline and report-only
   results carry no before/after code — the AC2 scope decision above). A brief is not approved or applied: a
   structural brief becomes an approvable before/after proposal once its diff is materialized against the live
   targets (full catalog: plan §3):
   - *mechanical* (one page artifact, behaviour-preserving under stated preconditions): agent/plan codes removed
     from comments (opt-in), a GUID replaced by an exported constant of a module the page already binds through a
     static AMD slot;
   - *guided* (one page artifact, may change a return value, control flow or error policy; the concrete diff is
     reviewed before approval): `return next?.handle(request)` in any position, `catch` policy, `Promise.all`
     for loads, batched rights reads;
   - *structural* (several artifacts): move logic into `<PageSchema>Module`, replace copies with one shared
     function — handlers are never merged; each feature keeps its own handler, order and `next` behaviour;
   - *report-only*: rules without a recipe (`numeric-comparison-type`, `widget-filter-pinned-record`,
     `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`, `unused-module-export`,
     `designer-readonly-binding`) and any uncatalogued rule.
5. **Apply** — writes only where clio can guard them: the existing unlocked editable layer that
   `get-page` resolved, on a target the developer declared exclusive, with `require-checksum` (clio ≥ 8.1.0.165; it
   refuses a missing or blank checksum but is not atomic), on a page
   without baseline Error findings (those pages stay analysis-only), and only when a runtime check is available — a
   form page with a runtime baseline (list pages and pages without a baseline stay analysis-only). In a structural
   change set (PR-E2) these preconditions hold for every artifact, modules included, and for every affected page
   (the source page, every page written and every consumer of a written module), each checked against its own runtime
   baseline; the runtime gate runs before the change set's first write (the module write); it also runs before a replacing-schema create (PR-F), with the same page preconditions (no chart widgets, no baseline Error findings). A page with chart widgets stays analysis-only as a whole, because clio's before-save preprocessing can
   re-serialize its `viewConfigDiff` on any write, until clio can preview the persisted body of a replace. Per approved proposal: runtime baseline →
   re-read and compare with the pre-proposal body and checksum → candidate with no Error finding → `update-page`
   in replace mode with explicit target, checksum and `require-checksum`, dry-run then write → checkpoint right after the write →
   byte-exact read-back (a mismatch stops the run in a recorded state and lists the page for manual cleanup) →
   re-lint and runtime check → on failure, rollback of this change set with the checkpoint checksum as pin. Runtime checks open the page without any click or other UI action and classify every request on the exercised
   path (open, platform loads, attribute changes, navigation away); known or unknown writes need the developer's authorization; forms open on a test
   record the developer designated; no baseline or a list page → no write (analysis-only). Mechanical page edits ship first
   (PR-D), guided page edits next (PR-E1); non-exclusive targets wait for a clio atomic conditional save, structural
   apply (modules, schemas, resources) waits for clio's guarded module create (the guarded module write and guarded
   delete have shipped) (PR-E2); writes
   into a replacing schema wait for clio's guarded replacing-schema create and layer read (PR-F).
6. **Report** — what was found, applied, skipped and why; remaining findings.

## Open questions

- Noise on non-migrated pages: `handler-without-next` fires on custom `usr.*` requests handled once (116 hits on
  PackageStore) — but the architecture rule says custom requests pass `next` too, so relaxing it is a decision,
  not a default; GUIDs in `viewConfig` are often legitimate lookup defaults (78 hits). Severity model for a
  developer audit (no "blocking" — ranked proposals) and per-rule tuning needed.
- Unused exports: on an existing app the inspected pages are rarely all consumers — reported as "not referenced
  in the inspected scope", never removed on that evidence alone.
- `viewConfigDiff` is not always strict JSON — parse as a JS expression.
- Benchmark: OOTB pages are a poor sample (only 97 of 1239 have handlers). Candidates: MbMigrationBench (PR
  #293) built pages, the MbContract recorded bundles, customer-like pages on a stand.
- Telemetry `workflow` value: plan defaults to the existing `app-maintenance` (a new value also needs clio's
  accepted vocabulary).
- Trigger wording so the skill does not collide with `creatio-ui-guidelines` ("auditing a page").
- Skill name (working name: `freedom-page-optimizer`).
