# Freedom UI page optimizer — development plan

Jira: ENG-108326 (epic ENG-95286). Design: [freedom-page-optimizer.md](freedom-page-optimizer.md).
Status: plan, 2026-12-01. Effort figures are rough estimates, not measurements.

## 0. Prerequisites and ground rules

| # | Item | Why |
|---|---|---|
| 0.1 | PR #330 (integration branch → `main`) merged, together with #328/#329 and #293 | Every engine file this plan touches (`quality.mjs`, `designspec.mjs`, `migrate.mjs`) is still moving there. Implementation branches start from `main` after that. |
| 0.2 | clio ≥ 8.1.0.161 on the developer machine | `validate-page` lints client modules and carries `handler-without-next`, `catch-discards-error`, `rights-read-not-batched`, `designer-readonly-binding` (clio #2012, #2019, #2024). |
| 0.3 | A Creatio stand with a test app for apply-flow checks | The apply loop writes pages; it is never exercised against a shared or customer environment. |
| 0.4 | Benchmark set agreed (see §7) | Rule tuning and the apply loop need pages with real handler code; OOTB pages mostly have none (97 of 1239 in PackageStore 7.8.0). |

Ground rules for every PR below:
- Behaviour of the migration skill does not change unless the PR says so; migration engine goldens stay byte-identical.
- The migration `SKILL.md` does not grow (95 000-byte budget, ~2 bytes headroom).
- Zero npm dependencies in shipped code; acorn stays vendored with its integrity pins.
- `pytest tests/` and `npm test` (engine) green locally before every push; comment hygiene applies to `skills/`, `references`, `engine-tests/`.

## 1. PR-A — shared page-quality engine (behaviour-neutral refactor)

Goal: one lint engine used by the migration skill and the new skill. ~3–4 days.

| Step | Work | Files |
|---|---|---|
| 1.0 | Spike: confirm where shared code can live so it ships in every plugin install (Claude, Codex, Cursor, Copilot). Candidates: `skills/_shared/page-quality/` (check the plugin manifests copy `_`-prefixed folders at runtime; `_workflow-core` is inlined at build time, so it is no precedent) or the engine living inside the new skill with the migration skill importing it by relative path. Decide and record in the design doc. | `.claude-plugin/*`, `.codex-plugin/*`, `.cursor-plugin/*`, `.github/plugin/*`, `scripts/build-workflows.mjs` |
| 1.1 | Split the AST helper slice out of `engine.mjs` into `ast.mjs`: `getAcornParse`, `findDefineCall`, `findFactoryReturn`, `parseDefineModule`, `parseJsExpression`, `stringSlots`, `walkAstBounded` (+ `MAX_WALK_NODES`, `MAX_WALK_DEPTH`), `pushChildren`, `childNodesOf`, `staticPropKey`, `isFnNode`, `isFunction`, `lineOf`, `endLineOf`, vendor gate. `engine.mjs` re-exports them so its importers do not change. | `engine/engine.mjs` → `<shared>/ast.mjs` |
| 1.2 | Move `nearcopy.mjs` as-is. | `<shared>/nearcopy.mjs` |
| 1.3 | Split `conventions.mjs`: pure bundle readers (`GUID_RE`, `NAME_KINDS`, `DEFAULT_REQUEST_PREFIX`, `MODULE_SCHEMA_NAME`, `normalizePrefix`, `prefixesOf`, `bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `topLevelReexports`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, GUID index over a plain `Map` of constants sources) go to `<shared>/bundle.mjs`; manifest-bound functions (`conventionsOf`, `conventionFacts`, `projectConventionsIssues`, `constantsGuidIndex`, `conventionsPlanLines`, `conventionsTaskLines`, `recordIdsUsed`) stay. | `engine/conventions.mjs`, `<shared>/bundle.mjs` |
| 1.4 | Move `quality.mjs`. Replace manifest input with an options object: `{ thresholds, constantsGuids, listPage, planCodes: false, decisionExemptions: [], created, external, wholeRun }`. Migration call sites pass `planCodes: true` and their exemptions — output unchanged. | `<shared>/quality.mjs`, `engine/designspec.mjs` (`qualityRunOf`, `codeQualityRows`), `engine/codemap.mjs` |
| 1.5 | Break the `codemap.mjs` ↔ `designspec.mjs` cycle: move `esc` to a tiny shared util, give `codemap.mjs` its own entry reader in place of `verifyCtx`; move the pure core (`analyzePageCode`, `findingCount`, `findingPhrases`, `viewRequests`, `renderCodeMap`, `runModuleFindings`) to `<shared>/codemap.mjs`. | `engine/codemap.mjs`, `engine/designspec.mjs` |
| 1.6 | Extract `walkModuleCalls` with its helpers (`moduleCallsIn`, `moduleShapeOf`, `functionBodiesOf`, `calledOwn`, `calleesOf`, `callPath`, `callPathText`, `codeOnly`, `calledIn`, `withoutComments`, `typeSent`) behind `{ modules: Map, aliases }`; `unfiledModuleText` stays in the migration engine. Keep the regex implementation (it is the tested one). | `engine/designspec.mjs` → `<shared>/modulewalk.mjs` |
| 1.7 | Move `vendor/acorn.cjs` + `provenance.json` + `verify-vendor*.mjs` if the shared location needs them; update `.github/workflows/pr.yml` (vendor path lines) and `scripts/audit-vendored-acorn.mjs` in the same commit. | CI + scripts |
| 1.8 | Old module paths keep re-exports so `engine-tests/classic-to-freedom/run-mapper-quality.mjs`, `run-codemap.mjs`, `run-mapper-conventions.mjs` keep working; add `engine-tests/page-quality/` unit tests that import the shared paths directly. | engine-tests |

Exit criteria: migration goldens byte-identical; `npm test`, `pytest tests/`, eslint, vendor audit green; migration `SKILL.md` bytes unchanged; rule list still in step with clio `PageBodyAstLinter.Quality.cs` (document the sync point in the shared `quality.mjs` header).

## 2. PR-B — standalone analysis CLI

Goal: `node <shared>/page-quality.mjs` analyses any Freedom page offline. ~3 days.

| Step | Work |
|---|---|
| 2.1 | Inputs: a saved `get-page` response / `bundle.json`, OR a raw `body.js` (`define(...)` with `SCHEMA_*` markers), OR a folder of pages. Raw-body reader extracts `SCHEMA_HANDLERS`, `SCHEMA_CONVERTERS`, `SCHEMA_VALIDATORS`, `SCHEMA_VIEW_CONFIG_DIFF`, `SCHEMA_VIEW_MODEL_CONFIG(_DIFF)`, `SCHEMA_MODEL_CONFIG(_DIFF)`, `SCHEMA_DEPS`, `SCHEMA_ARGS`; config sections parsed as JS expressions (not strict JSON — some PackageStore bodies fail `JSON.parse`). |
| 2.2 | `--modules <dir>`: client module sources; the CLI follows `SCHEMA_DEPS` recursively through the module-walk (1.6), including re-exports, and reports modules it could not find instead of skipping silently. |
| 2.3 | `--pages <dir>` enables run-wide rules across sibling pages (duplicates across pages/modules, near-copies, shared values in two modules, unused exports with `wholeRun`). |
| 2.4 | Developer severity profile (`--profile developer`, default for the new skill): every finding is `high` / `medium` / `low` / `info`, never "blocking". Initial tuning from the PackageStore scan: `handler-without-next` on a custom request that only this page handles → `low` with an explanation; `guid-literal-data-reference` inside `viewConfig` lookup defaults → `info`; `plan-code-in-comment` off; `page-without-module` → `medium` and only when handlers exceed a size threshold. Migration keeps its own profile. |
| 2.5 | Output: `findings.json` (schema: `id`, `rule`, `severity`, `scope` page/module/run, `file`, `section`, `line`, `snippet`, `recipe`, `tier`) and `findings.md` (human report grouped by severity and by page area). Exit codes: 0 no findings ≥ medium, 2 findings, 1 unreadable input. |
| 2.6 | Tests: fixtures under `engine-tests/page-quality/fixtures/` — 5–8 raw bodies with handler code (OOTB PackageStore pages such as `OAuthClientAppEditPage`, `SegmentResumeModalPage`, `SysDataSegment_FormPage`), the MbContract recorded bundles and module-lint sets; golden `findings.json` per fixture; a corpus smoke script (not in CI) that runs over a local PackageStore checkout and asserts no crash / no unreadable body. |

## 3. PR-C — fix recipes and the proposal engine

Goal: every finding maps to a proposal; mechanical ones are produced as exact edits. ~4–5 days.

| Step | Work |
|---|---|
| 3.1 | Recipe catalog `references/recipes.md` (human) + `recipes.mjs` (machine): per rule — tier (`mechanical` / `structural` / `report-only`), preconditions, the target shape (from `page-code-architecture.md` rules 1–6 and clio-knowledge `page-schema` guides, referenced via `get-guidance`), how to verify. |
| 3.2 | Mechanical transforms as AST-located text edits on the original source (keep formatting): `return next?.handle(request)` where the handler calls but does not return it; `catch` that only logs → rethrow or user notification per recipe; independent sequential awaits → `Promise.all`; plan/agent codes in comments → removed; hard-coded record GUID → named constant in the page's constants module (asks which module when the project has one). Each transform is idempotent and re-linted: the finding must disappear and no new finding may appear. |
| 3.3 | Structural proposals as briefs, not text edits: move handler logic into `<PageSchema>Module` (create or extend, add to `SCHEMA_DEPS`/`SCHEMA_ARGS`); replace copies with one shared function; merge duplicate handlers; batch rights reads (`getCanExecuteOperations`). The engine emits the brief (what, where, target shape, call sites) and the verification predicate; the agent writes the code. |
| 3.4 | `report-only` rules until a recipe exists: `numeric-comparison-type`, `widget-filter-pinned-record`, `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`. |
| 3.5 | `proposals.md`: `P1..Pn` ranked by severity × reach, each with rule, location, tier, before/after diff (mechanical) or brief (structural), risk note, and the status column (`proposed` / `approved` / `applied` / `skipped` / `failed`). |
| 3.6 | Tests: one golden per mechanical transform (before, after, re-lint clean), plus negative cases (precondition not met → no edit). |

## 4. PR-D — the skill

Goal: `skills/freedom-page-optimizer/` (working name) drives analyse → propose → apply. ~4–5 days.

| Step | Work |
|---|---|
| 4.1 | Layout: `SKILL.md` (router, short), `agents/openai.yaml`, `references/{analyse,propose,apply,layers-and-packages,report}.md`. |
| 4.2 | Run folder per page: `.freedom-page-optimizer/<Schema>/<timestamp>/` with `original/` (body + modules as read), `findings.json`, `proposals.md`, `worklog.md`, `report.md`. Never reuse `.clio-pages/` (`get-page` overwrites it). |
| 4.3 | **Scope**: environment + page; `get-page-hierarchy` for the layer chain; decide which layer belongs to the developer's package. Foreign / OOTB layers are read-only; a change there means a replacing schema in a package the developer names (`package-choice-required` handling). |
| 4.4 | **Read**: `get-page` into the run folder; `get-client-unit-schema` for every module in the `SCHEMA_DEPS` closure; optional sibling pages of the same app for run-wide rules. |
| 4.5 | **Analyse**: CLI from PR-B; `validate-page` dry-run on the UNCHANGED body (a page clio already refuses to save is reported first — no apply until it is resolved); optional `page-smoke` baseline (browser consent once, never `click`); UX lens through `creatio-ui-guidelines` (loaded by skill name), its findings in a separate report section. |
| 4.6 | **Propose**: `proposals.md` from PR-C; the developer approves by id (`P3, P5`), by tier or all-mechanical; nothing is applied without an approval recorded in `worklog.md`. |
| 4.7 | **Apply** one approved proposal at a time: edit → `update-page` / `update-client-unit-schema` with `dry-run` → write → re-read → re-lint (finding gone, nothing new) → `page-smoke` without `click` (no new console errors, same buttons/fields) → status in `proposals.md`. Stop and ask on `conflict: true`, on `package-choice-required`, on a new Error-level lint, or on a smoke regression. |
| 4.8 | **Rollback**: `original/` is the restore point; the skill offers a restore of a page or module to its original body through the same write path. |
| 4.9 | **Report**: found / applied / skipped (with reason) / remaining, per page; links to the run folder files. |

## 5. PR-D (cont.) — repository integration

| Step | Work |
|---|---|
| 5.1 | Frontmatter: `name` = folder, `description` ≤ 1024 bytes, strict YAML; trigger phrases ("optimize / refactor / review the code of an existing Freedom UI page", "improve page handlers") disjoint from `creatio-ui-guidelines` ("audit page layout / UX"); add load-bearing substrings to the frontmatter test. |
| 5.2 | Telemetry: new `workflow` value (e.g. `page-optimization`) in `tests/test_product_telemetry_contract.py` (`SKILL_WORKFLOWS`), `context/product-telemetry.md`, `hooks/telemetry/reminder.mjs` — or reuse `app-maintenance` (decide in 0.x). |
| 5.3 | README skills table, release notes entry, `agents/openai.yaml`; check plugin manifests pick the skill up automatically. |
| 5.4 | pytest structure tests for the new skill (references exist, links resolve, no ticket keys in shipped text). |

## 6. PR-E — structural recipes hardening

After the first real runs: tighten the briefs for module extraction and deduplication, add verification predicates (call graph after the change reaches the same requests; no handler lost), add examples to `references/recipes.md`. ~2–3 days.

## 7. Validation

| Check | How | Pass |
|---|---|---|
| Precision | Run the CLI on the benchmark set; triage 50 findings by hand | ≥ 80% of `high`/`medium` findings judged worth fixing |
| Corpus robustness | Corpus smoke over PackageStore | 0 crashes, 0 unreadable bodies |
| Apply safety | Apply all mechanical proposals on 3 benchmark pages on the stand | Every write re-lints clean; `page-smoke` shows no new console errors; page still saves in the designer |
| Structural | Apply 2 structural proposals (module extraction, dedupe) | Behaviour unchanged on manual check; findings gone |
| Migration unaffected | Migration engine goldens + one migration dry run | Identical output |

Benchmark set: pages built by the migration on the MbMigrationBench package (#293), the MbContract recorded bundles, 3–5 PackageStore pages with handler code, one hand-written page on the test stand that deliberately violates each recipe.

## 8. PR slicing and order

1. PR-A shared engine (refactor, no behaviour change)
2. PR-B standalone CLI
3. PR-C recipes + proposals (mechanical first)
4. PR-D skill + repository integration
5. PR-E structural hardening
6. Validation report (§7) attached to ENG-108326

PR-B and PR-C can overlap once PR-A is merged; PR-D needs both. Rough total: 16–20 developer days.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Third copy of the rules drifts from clio `PageBodyAstLinter` | Sync point documented in the shared `quality.mjs`; a test that compares rule ids with clio's mirror doc; long term — move page-local rules into clio and keep only run-wide rules in the toolkit. |
| Noise on hand-written pages erodes trust | Developer profile (2.4), precision check (§7), `info` severity for context-dependent rules. |
| Applying changes breaks behaviour | One proposal per write, dry-run, re-lint, smoke, `original/` restore, structural changes only with explicit approval. |
| Writing into a foreign / OOTB layer | Layer ownership check in 4.3; replacing schema only after the developer names the package. |
| Legacy page already blocked by an Error rule | Pre-check in 4.5 reports it before any proposal. |
| Moving the engine breaks the migration skill | Re-exports at old paths, byte-identical goldens, SKILL.md untouched. |

## 10. Open decisions

- Shared code location (1.0).
- Skill name (working: `freedom-page-optimizer`).
- Telemetry `workflow` value (5.2).
- Whether UX findings can be applied by this skill or only reported and handed to `creatio-ui-guidelines`.
- Whether page-local toolkit-only rules move into clio (separate clio PRs) after this skill ships.
