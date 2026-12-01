# Freedom UI page optimizer — design draft

Status: draft, 2026-12-01. Implementation starts from `main` after the Classic→Freedom integration branch
(`feature/ENG-106456-migration-feedback-fixes`, PR #330) is merged.

## Goal

A skill that helps developers improve EXISTING Freedom UI pages — any page, not only pages produced by the
Classic→Freedom migration. Three modes, each usable alone:

1. **Analyse** — read the page, its parent layers and the client modules it imports; produce ranked findings.
2. **Propose** — turn findings into concrete improvement proposals with before/after code and risk tier.
3. **Apply** — apply the proposals the developer approved, one at a time, with a safe write cycle.

## Decisions (Alex, 2026-12-01)

| Topic | Decision |
|---|---|
| Lint source | A shared engine extracted from the migration engine (`quality.mjs`, `nearcopy.mjs`, AST helpers, bundle readers), used by both the migration skill and the new skill. clio `validate-page` stays the save-time gate. |
| Apply scope | Mechanical AND structural improvements, each approved by the developer separately. |
| Base | `main` after PR #330 merges; no work on top of the integration branch. |
| Analysis scope | Code (page + client modules) by this skill; UX/layout delegated to `creatio-ui-guidelines` by skill name. |

## What exists to reuse

- **Migration engine lint** (`skills/classic-to-freedom-migration/engine/quality.mjs` on the integration branch):
  25 rule ids, detect-only. Imports only `engine.mjs` (acorn helpers), `conventions.mjs` (`GUID_RE`,
  `bundleDeps`) and `nearcopy.mjs` — never `designspec.mjs`. Verified standalone: run with no manifest on
  1239 raw Freedom page bodies from PackageStore 7.8.0 — 0 crashes, 0 unreadable.
- **Run-wide rules only the toolkit has**: `duplicate-function-across-pages`, `duplicate-handler-across-pages`,
  `duplicate-function-across-modules`, `shared-value-in-two-modules`, `unused-module-export`,
  `wrapped-call-inlined`, plus `paged-read-loop`, `unchecked-write-result`, `widget-filter-pinned-record`,
  `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`.
- **clio**: `get-page` (writes `.clio-pages/<schema>/{body.js,bundle.json,meta.json}`, keeps a checksum
  baseline, overwrites the folder), `validate-page` (22 `PageBodyAstLinter` rules; also lints client module
  bodies), `update-page` (dry-run, conflict detection, `package-choice-required`; 5 Error rules block a save),
  `get-client-unit-schema` / `update-client-unit-schema`, `get-page-hierarchy`, `page-smoke`. Minimum clio
  8.1.0.161.
- **Fix recipes**: `references/page-code-architecture.md` (migration skill) rules 1–6 are generic Freedom code
  guidance: a platform handler only routes; one handler per feature and `return next?.handle(request)`; logic
  in a `<PageSchema>Module` client module; parallel reads; writes report their outcome and `catch` keeps the
  error; batched rights reads. clio-knowledge `guidance/mcp/guides/page-schema/*` is the platform norm —
  referenced through `get-guidance`, never copied.
- **Flow template**: `creatio-mobile-page-conversion` (read existing page → analyse → gate → write).

## Shared engine extraction

Location (decided in the plan, step 1.0): **B** — the shared modules stay in the migration engine folder, made
migration-agnostic, and the new skill imports them; or **A** — `skills/_shared/page-quality/`, which needs the whole
vendor distribution moved and an installed-artifact check that `_`-prefixed folders ship at runtime. The
complete dependency/export map, the extraction steps and the CI paths are in
[freedom-page-optimizer-plan.md](freedom-page-optimizer-plan.md) §1.

| Piece | Action |
|---|---|
| AST helpers in `engine.mjs` (`getAcornParse`, `parseDefineModule`, `parseJsExpression`, `walkAstBounded`, `staticPropKey`, `isFnNode`, `childNodesOf`, …) | Split into `ast.mjs`; Classic schema parser stays in the migration engine. |
| `nearcopy.mjs` | Re-pointed to the shared AST slice (it imports `./engine.mjs`). |
| `quality.mjs` | Positional signatures kept for the migration; a trailing options bag adds `planCodes` (the `D\d+` regex misfires on ordinary code); migration decisions stay in verify, outside lint; a `lintPage(entry, options)` adapter serves the optimizer. |
| `conventions.mjs` bundle readers (`bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, GUID index) | Split out; manifest-bound functions stay in the migration engine. |
| `codemap.mjs` core (`analyzePageCode`, `renderCodeMap`, `runModuleFindings`) | Move; break the `codemap.mjs` ↔ `designspec.mjs` import cycle (`esc`, `verifyCtx`). |
| Module dependency closure | Read with `importClosure` (`codemap.mjs`, parsed `define` dependency arrays). `walkModuleCalls` (`designspec.mjs`, regex call reachability) is extracted only as an advisory helper — it skips uncalled imports and is no proof that behaviour is preserved. |
| Vendored acorn | Stays in place for location B. For location A the whole distribution moves (`acorn.cjs`, `acorn-LICENSE.txt`, `provenance.json`, `verify-vendor*.mjs`) with every path consumer: `pr.yml`, `scripts/audit-vendored-acorn.mjs`, `eslint.config.mjs`, root `package.json`, `.sonarcloud.properties`, `run-infra.mjs`. |

Constraints: the migration engine goldens import by path (keep re-exports or update `run-mapper-quality.mjs`,
`run-codemap.mjs`, `run-mapper-conventions.mjs`); the migration `SKILL.md` must not grow (95 000-byte budget);
rules stay in step with clio `PageBodyAstLinter.Quality.cs`.

## Skill flow

1. **Scope** — environment, page schema name; resolve the layer chain (`get-page-hierarchy`) and which layer
   belongs to the developer's package. OOTB / foreign-package layers are read-only; a change to them means a
   replacing schema in a package the developer names.
2. **Read** — `get-page` into a run folder of the skill (not the shared `.clio-pages` folder, which is
   overwritten); keep the original body; read every client module from `SCHEMA_DEPS` recursively.
3. **Analyse** — shared engine lint over page + modules (+ sibling pages of the same app when the developer
   wants run-wide checks); `validate-page` dry-run of the UNMODIFIED body to detect a page that clio already
   refuses to save; optional `page-smoke` baseline (browser consent, never `click`); UX lens via
   `creatio-ui-guidelines`.
4. **Propose** — findings grouped into proposals, ranked by impact; each proposal names the rule, the code
   location, the recipe, before/after code and its tier (full catalog: plan §3):
   - *mechanical* (one artifact, provably behaviour-preserving): `return next?.handle(request)` when the call is
     the last statement, agent/plan codes removed from comments, a GUID replaced by an exported constant of a
     module the page already imports;
   - *guided* (one artifact, changes control flow or error policy, needs a targeted check): `catch` policy,
     `Promise.all` for loads, a `next` call in the middle of a handler, batched rights reads;
   - *structural* (several artifacts): move logic into `<PageSchema>Module`, replace copies with one shared
     function — handlers are never merged; each feature keeps its own handler, order and `next` behaviour;
   - *report-only*: rules without a recipe (`numeric-comparison-type`, `widget-filter-pinned-record`,
     `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`, `unused-module-export`).
5. **Apply** — per approved proposal, a change set with content baselines: re-read and compare hashes →
   candidate validated offline (no new Error finding; baseline ones may stay) → dry-run → write → re-read,
   re-lint → runtime check (edit mode on a test record; open-time writes need authorization; `unverified` when no
   baseline or a list page) → re-analyse and mark stale proposals. Conflict, `package-choice-required`, a hash
   mismatch or a regression stops and asks. Nothing is applied without the developer's approval. Mechanical
   apply ships first; guided and structural apply ship only with multi-artifact change sets and compensation.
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
