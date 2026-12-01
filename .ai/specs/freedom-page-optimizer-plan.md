# Freedom UI page optimizer — development plan

Jira: ENG-108326 (epic ENG-95286). Design: [freedom-page-optimizer.md](freedom-page-optimizer.md).
Status: plan rev. 2, 2026-12-01 — revised after an independent review (Codex, gpt-6-astra) that verified the
first revision against the code. Effort figures are rough estimates, not measurements.

## 0. Prerequisites and ground rules

| # | Item | Why |
|---|---|---|
| 0.1 | PR #330 (integration branch → `main`) merged, together with #328/#329 and #293 | Every engine file this plan touches (`quality.mjs`, `designspec.mjs`, `migrate.mjs`, `codemap.mjs`) is still moving there. Implementation branches start from `main` after that. |
| 0.2 | clio ≥ 8.1.0.161 on the developer machine | `validate-page` lints client modules and carries `handler-without-next`, `catch-discards-error`, `rights-read-not-batched`, `designer-readonly-binding` (clio #2012, #2019, #2024). |
| 0.3 | A Creatio stand with a test app for apply-flow checks | The apply loop writes pages and modules; it is never exercised against a shared or customer environment. |
| 0.4 | Benchmark set agreed (see §8) | Rule tuning and the apply loop need pages with real handler code; OOTB pages mostly have none (97 of 1239 in PackageStore 7.8.0). |

Ground rules for every PR:
- The migration skill's **outputs** (plan, verify rows, `migration-result.md`) stay byte-identical unless the PR
  says otherwise. Test implementations may change where they assert source layout — each such change is named.
- The migration `SKILL.md` does not grow (95 000-byte budget, ~2 bytes headroom).
- Zero npm dependencies in shipped code; acorn stays vendored with its integrity pins and licence.
- `pytest tests/`, `npm test` (engine), eslint and the vendor audit green locally before every push; comment
  hygiene applies to `skills/`, `references`, `engine-tests/`.
- Lint findings are evidence for a proposal, never proof that a change preserves behaviour (see §3 tiers and §8).

## 1. PR-A — shared page-quality engine (behaviour-neutral refactor)

Goal: one lint engine used by the migration skill and the new skill. ~4–5 days.

### 1.0 Decisions and the dependency map (first commit of PR-A)

1. **Location.** Two options, chosen by an installed-artifact check (install the plugin through the release /
   installer path for Claude, Codex, Cursor and Copilot and import the module from the installed copy — not
   manifest inspection):
   - **A.** `skills/_shared/page-quality/` — clean ownership; requires moving the vendor distribution (1.7) and
     confirming `_`-prefixed folders ship at runtime (`_workflow-core` is inlined by `scripts/build-workflows.mjs`,
     so it is no precedent).
   - **B.** the modules stay in `skills/classic-to-freedom-migration/engine/`, made migration-agnostic; the new
     skill imports them by relative path. No vendor move, no CI path changes; ownership is less obvious.
   Recommendation: B for PR-A (lowest risk), A later only if a third consumer appears.
2. **Dependency/export map.** A script lists, for every function and constant to be shared, its private helpers
   and module-level state, so nothing is missed. Known items the first revision omitted:
   - `engine.mjs`: `WALK_SKIP_KEYS` (needed by `pushChildren`), the vendor-integrity state `__vendorCheck` /
     `__acornParse` and its test seam — parser state must stay single, whichever module owns it;
   - `conventions.mjs`: `isStringLiteral`, `IDENT_RE`, `paramName`, `pairSlots`, `depSlots`, `isFunctionNode`,
     `referenceCall`, `destructuredReferences`, `objectReexports`, `topLevelReexports`, `entryRequest`,
     `handlerRequests`, `registeredNames`, and for the GUID index `guidIndexOf`, `moduleGuids`, `factoryVars`,
     `factoryAssignments`, `memberChain`, `walkValue`, `childEntries`, `readModule`, `moduleIssue`;
   - `designspec.mjs` (module reachability): `calledMembers`, `closingParen`, the string/comment scanners, the
     regex constants (`NOT_IN_WORD`, `IDENT`, `PLATFORM_REQUEST_PREFIX`) and `esc`;
   - `nearcopy.mjs` imports `./engine.mjs`, so it moves only together with the AST slice.
   The map is committed as a table in the design doc and checked by an import-smoke test (both entry points —
   migration and optimizer — import every shared symbol).

### 1.1–1.8 Steps

| Step | Work | Files |
|---|---|---|
| 1.1 | AST slice of `engine.mjs` → `ast.mjs`: `getAcornParse` + vendor gate state, `findDefineCall`, `findFactoryReturn`, `parseDefineModule`, `parseJsExpression`, `stringSlots`, `walkAstBounded` (+ `MAX_WALK_NODES`, `MAX_WALK_DEPTH`), `WALK_SKIP_KEYS`, `pushChildren`, `childNodesOf`, `staticPropKey`, `isFnNode`, `isFunction`, `lineOf`, `endLineOf`. `engine.mjs` re-exports them. | `engine.mjs`, `ast.mjs` |
| 1.2 | `nearcopy.mjs` re-pointed to `ast.mjs`. | `nearcopy.mjs` |
| 1.3 | `conventions.mjs` split: pure bundle readers (`GUID_RE`, `NAME_KINDS`, `DEFAULT_REQUEST_PREFIX`, `MODULE_SCHEMA_NAME`, `normalizePrefix`, `prefixesOf`, `bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, GUID index over a plain `Map` of constants sources) with their private helpers → `bundle.mjs`; manifest-bound functions stay. `conventions.mjs` re-exports the moved names (importers: `mapper.mjs`, `assemble.mjs`, `designspec.mjs`, `tasks.mjs`, `migrate.mjs`, `codemap.mjs`, `quality.mjs`). | `conventions.mjs`, `bundle.mjs` |
| 1.4 | `quality.mjs`: **positional signatures kept** (`lintPageQuality(entry, thresholds, constantsGuids, {listPage})`, `lintModuleQuality`, `lintRunQuality(pages, thresholds, constantsGuids, modules, external, wholeRun, created)`); a new trailing options bag only adds `planCodes` (default `true` for migration compatibility). Migration decisions stay where they are applied today — in verify (`designspec.mjs` `codeQualityRows` / `resolveQualityVk`), never inside lint. A thin `lintPage(entry, options)` adapter serves the optimizer. | `quality.mjs` |
| 1.5 | Break the `codemap.mjs` ↔ `designspec.mjs` cycle: `esc` → tiny shared util; `codemap.mjs` CLI gets its own entry reader instead of `verifyCtx`. Pure core (`analyzePageCode`, `findingCount`, `findingPhrases`, `viewRequests`, `renderCodeMap`, `runModuleFindings`, `importClosure`) usable without designspec. | `codemap.mjs`, `designspec.mjs` |
| 1.6 | **Dependency closure ≠ call reachability.** Export `importClosure` (`codemap.mjs`, parsed `define` dependency arrays) as the module reader. `walkModuleCalls` (regex call reachability, `designspec.mjs`) is extracted only as an *advisory* reachability helper behind `{ modules, aliases }`; it is never used to read modules or to argue that behaviour is preserved (it skips uncalled imports and template-literal expressions). | `codemap.mjs`, `modulewalk.mjs` |
| 1.7 | Only for location A: move the whole vendor distribution (`acorn.cjs`, `acorn-LICENSE.txt`, `provenance.json`, `verify-vendor*.mjs`) and update every path consumer in the same commit: `.github/workflows/pr.yml`, `scripts/audit-vendored-acorn.mjs`, `eslint.config.mjs`, root `package.json` (coverage exclusions), `.sonarcloud.properties` (comment + `sonar.exclusions`), `engine-tests/classic-to-freedom/run-infra.mjs` (`VENDOR`). Keep executable CLI wrappers at old paths where scripts call them. | CI, scripts, configs |
| 1.8 | Tests: new `engine-tests/page-quality/` runner wired into **both** the engine `package.json` `test` script and the CI runner lists (`run-infra.mjs` enforces they match; cross-platform jobs included). Update the source-layout assertion in `run-mapper-quality.mjs` (`quality.mjs imports only engine siblings`) explicitly. Import-smoke test from 1.0. | engine-tests, CI |

Exit criteria: migration goldens and verify output byte-identical; `npm test`, `pytest tests/`, eslint, vendor
audit green; migration `SKILL.md` bytes unchanged; installed-artifact import check green for every host.

## 2. PR-B — standalone analysis CLI

Goal: `node <shared>/page-quality.mjs` analyses any Freedom page offline. ~4 days.

| Step | Work |
|---|---|
| 2.0 | **Interface contract first** (agreed before PR-B and PR-C run in parallel): `findings.json` schema — stable finding id = hash(rule, artifact, normalized snippet); `artifact` (schema name + layer/package); `sourceHash` of the artifact body; `range` as offsets into the ORIGINAL body (not section-relative lines); `severity`; `scope` (page / module / inspected-scope); `recipe` id (catalog stub, may be `none`). |
| 2.1 | Inputs: a saved `get-page` response / `bundle.json`, a raw `body.js` (`define(...)` with `SCHEMA_*` markers), or a folder. **Non-executing normalization layer** for config sections (`SCHEMA_VIEW_CONFIG_DIFF`, `SCHEMA_VIEW_MODEL_CONFIG(_DIFF)`, `SCHEMA_MODEL_CONFIG(_DIFF)`): parse as a JS expression and convert literal-only trees (objects, arrays, strings incl. single-quoted, numbers, booleans, null, template literals without expressions) to values with an offset map back to the body; anything else (calls, identifiers, spreads) yields an explicit `section partially analysed` diagnostic — never a silent skip, never `eval`. |
| 2.2 | `--modules <dir>`: read the dependency closure with `importClosure` (parsed `SCHEMA_DEPS`, recursive); report missing bodies, dynamic dependencies and platform modules explicitly. |
| 2.3 | `--scope <dir>` adds sibling pages for cross-page rules (duplicates across pages/modules, near-copies, shared values in two modules). **No implicit `wholeRun`:** `unused-module-export` becomes "not referenced in the inspected scope"; it is promoted only when the developer declares the scope complete for that module (owner + all consumers inside it), and even then it is a proposal to review, never an automatic removal. |
| 2.4 | Developer severity profile (`--profile developer`): `high` / `medium` / `low` / `info`, no "blocking". `plan-code-in-comment` off; `guid-literal-data-reference` inside `viewConfig` lookup defaults → `info`; `page-without-module` → `medium` only above a handler-size threshold. `handler-without-next` keeps the architecture rule (it applies to custom requests too) at `medium` — relaxing it is an open decision (§11), not a default. Migration keeps its own profile. |
| 2.5 | Output: `findings.json` + `findings.md` (grouped by severity and page area). Exit codes: 0 no findings ≥ medium, 2 findings, 1 unreadable input. |
| 2.6 | Tests: fixtures under `engine-tests/page-quality/fixtures/` — 5–8 raw bodies with handler code (PackageStore pages such as `OAuthClientAppEditPage`, `SegmentResumeModalPage`, `SysDataSegment_FormPage`), a single-quoted / non-JSON config body, the MbContract recorded bundles and module-lint sets; golden `findings.json` per fixture; a corpus smoke script (not in CI) over a local PackageStore checkout asserting no crash and no silently skipped section. **Differential fixtures vs clio `validate-page`** for the rules both implement, pinned to a clio version. |

## 3. PR-C — recipes and the proposal engine

Goal: every finding maps to a proposal with an honest tier. ~4–5 days.

### Tiers

| Tier | Meaning | Applied in |
|---|---|---|
| **mechanical** | One artifact, exact edit, provably behaviour-preserving under stated preconditions | PR-D |
| **guided** | One artifact, agent-written change against a recipe, changes control flow or error policy; needs a targeted behavioural check | PR-E |
| **structural** | Several artifacts (new/changed module, dependencies, other pages) | PR-E |
| **report-only** | No recipe yet | never |

### Recipe catalog (initial)

| Rule | Tier | Precondition / note |
|---|---|---|
| `handler-without-next` — `next?.handle(request)` is the LAST statement of the handler body and its result is unused | mechanical | Edit to `return next?.handle(request)` (keep `await` form). Any other position (e.g. `await next?.handle(request); await post(request);`) → guided: capture the result, run the remaining work, return it at the end. |
| `plan-code-in-comment` / agent codes in comments | mechanical | Comment-only edit. |
| `guid-literal-data-reference` | mechanical only if an **exported** constant with the same value exists in a module the page **already imports** | Otherwise structural (create/extend constants module + import + package dependency). Non-exported constants in the GUID index never qualify. |
| `catch-log-only`, `catch-discards-error` | guided | Changing error policy can stop a bulk operation that used to continue; the recipe states the caller contract and the check. |
| `sequential-independent-awaits` | guided | The detector only checks that a later statement does not read an earlier load result; it accepts any `.load` and ignores mutations between calls. `Promise.all` needs proof of immutable inputs, no intervening effects and acceptable concurrent failure. |
| `paged-read-loop`, `unchecked-write-result`, `rights-read-not-batched` | guided | |
| `function-too-long`, `handler-too-many-nested-functions`, `page-without-module` | structural | Move logic into `<PageSchema>Module` (create or extend, add to `SCHEMA_DEPS` / `SCHEMA_ARGS`). |
| `duplicate-function-*`, `duplicate-handler-across-pages`, `shared-value-in-two-modules`, `wrapped-call-inlined` | structural | **Extract the shared implementation; never merge handlers.** Each feature keeps its own handler, order, conditions and `next` behaviour (architecture rule 2). |
| `numeric-comparison-type`, `widget-filter-pinned-record`, `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`, `unused-module-export` | report-only | |

### Steps

| Step | Work |
|---|---|
| 3.1 | `references/recipes.md` (human) + `recipes.mjs` (machine): tier, preconditions, target shape (page-code-architecture rules 1–6, clio-knowledge `page-schema` guides via `get-guidance`), verification predicate, required manual/behavioural check. |
| 3.2 | Mechanical transforms as edits at `range` offsets on the original body (formatting kept), idempotent, with negative cases where the precondition fails → no edit, tier downgraded with the reason. |
| 3.3 | Proposal identity and staleness: each proposal carries the finding ids and `sourceHash`es it was computed on; after any applied proposal the artifact is re-analysed and every proposal whose hashes or ranges changed is marked `stale` and recomputed — overlapping edits never apply blindly. |
| 3.4 | `proposals.md`: `P1..Pn` ranked by severity × reach; tier, artifacts touched, before/after diff (mechanical) or brief (guided/structural), risk note, required checks, status (`proposed` / `approved` / `applied` / `skipped` / `failed` / `stale`). |
| 3.5 | Tests: per recipe positive and negative behavioural fixtures (including `await next?.handle(request); await post(request);` and mutation-between-loads cases). |

## 4. PR-D — the skill: analyse, propose, apply mechanical

Goal: `skills/freedom-page-optimizer/` (working name). ~5–6 days.

### 4.1 Layout and run folder

`SKILL.md` (router), `agents/openai.yaml`, `references/{analyse,propose,apply,change-sets,layers-and-packages,runtime-checks,report}.md`.
Run folder `.freedom-page-optimizer/<Schema>/<timestamp>/`: `original/` (every artifact as read, with its
content hash and package), `findings.json`, `proposals.md`, `changesets/`, `worklog.md`, `report.md`. Never reuse
`.clio-pages/` (`get-page` overwrites it).

### 4.2 Ownership — per artifact, not per page

For the page layers (`get-page-hierarchy`) AND every module in the dependency closure: package, whether it is
editable by the developer, package dependencies, and known consumers (pages/modules in the inspected scope that
import it). A foreign or OOTB layer is read-only; a page change there goes into a replacing schema in a package the
developer names (`package-choice-required`). A module the developer does not own is never edited; proposals that
need it are downgraded or re-planned (copy into an owned module is itself a structural proposal).

### 4.3 Analyse

CLI from PR-B over page + closure (+ `--scope` siblings on request); `validate-page` on the UNCHANGED body to record
**baseline** Error-level findings; UX lens through `creatio-ui-guidelines` (loaded by skill name), its findings in a
separate report section, not applied by this skill.

### 4.4 Runtime-check safety (before any browser open)

- Classify opening side effects statically: open-time writes (init handlers that save, add-mode counters,
  mixin writes — reuse the migration's data-writing-page detection) and record that in `worklog.md`.
- Open forms only in **edit mode on an existing test record** (`record-id` read via `odata-read`, top 1, `Id`);
  a page that writes on open needs the developer's explicit authorization before any open.
- Baseline is **mandatory** whenever the report will claim "no regression"; without a comparable baseline the
  check is reported as `unverified`.
- List pages (`page-smoke` cannot open them): runtime check `unverified`, static checks only.
- `page-smoke` (buttons, fields, console errors) is a smoke signal, not a behavioural test; every guided or
  structural proposal lists the targeted manual check (save path, error path) it needs.

### 4.5 Propose

`proposals.md` from PR-C. Approval by id, by tier, or "all mechanical"; recorded in `worklog.md`. Nothing is applied
without a recorded approval.

### 4.6 Apply (mechanical only in this PR)

Per approved proposal, a **change set** in `changesets/P<n>.json`: artifacts with schema/package identity, parent
identity, content baseline (hash of what was read), new content, resource changes, schemas to create, write order,
checkpoint after each write.

1. Re-read every artifact; stop if its hash differs from the baseline (intervening edit).
2. Build the candidate body offline; `validate-page` / client-module lint on the candidate. A candidate may keep a
   **baseline** Error finding but may not add a new one.
3. `update-page` / `update-client-unit-schema` with `dry-run`, then the write.
4. Re-read, re-hash, re-lint: the target finding is gone, nothing new appeared; checkpoint recorded.
5. Runtime check per 4.4.
6. Re-analyse; mark stale proposals (3.3).

Stops and asks on `conflict: true`, `package-choice-required`, a new Error-level finding, a runtime regression, or a
hash mismatch. **Repair group:** when the page is already blocked by baseline Error findings, the developer may
approve a group of proposals that is validated and written together as one change set — the only exception to one
proposal per write.

### 4.7 Rollback

Rollback restores each artifact to its `original/` content **only if** its current content still equals the last
content this run wrote (otherwise stop: someone edited it since). For mechanical change sets (single artifact) that
is the whole compensation. Report what was restored and what could not be.

### 4.8 Report

Found / applied / skipped (reason) / stale / remaining; baseline vs final Error findings; runtime checks with
`verified` / `unverified`; manual checks the developer still has to do.

## 5. PR-D (cont.) — repository integration

| Step | Work |
|---|---|
| 5.1 | Frontmatter: `name` = folder, `description` ≤ 1024 bytes, strict YAML (`tests/test_frontmatter_yaml.py`). Routing: `creatio-ui-guidelines` triggers on any creation, editing or review of a Freedom page, so the optimizer **owns code analysis/refactoring of an existing page** and loads the guidelines as an overlay. Load-bearing description substrings go into `LOAD_BEARING_DESCRIPTION_SUBSTRINGS` in `tests/test_release_structure.py`; add representative routing prompts (code review of an existing page → optimizer; layout of a new page → guidelines) as a documented check. |
| 5.2 | Telemetry: use the existing `app-maintenance` workflow value (no clio vocabulary change). A new value would need `WORKFLOW_VALUES` **and** `SKILL_WORKFLOWS` in `tests/test_product_telemetry_contract.py`, `context/product-telemetry.md`, `hooks/telemetry/reminder.mjs` and clio's accepted vocabulary first. Define which stages an analyse-only run emits (per `get-tool-contract`). |
| 5.3 | README skills table, release notes entry, `agents/openai.yaml`; installed-artifact check that the skill and the shared engine load from an installed plugin. |
| 5.4 | pytest structure tests for the new skill (references exist, links resolve, no ticket keys in shipped text). |

## 6. PR-E — guided and structural apply

Structural apply ships only together with its safeguards. ~5–6 days.

| Step | Work |
|---|---|
| 6.1 | Multi-artifact change sets: create/extend module, `SCHEMA_DEPS`/`SCHEMA_ARGS` edits, package dependency checks, dependency-safe write order (module first, then the page that imports it), checkpoint per artifact. |
| 6.2 | Compensation for every partial failure: module created but page write failed → offer to delete the created module or keep it unused (report it); page written but re-lint/regression failed → restore page, then module; schemas created are recorded and listed in the report. |
| 6.3 | Verification predicates for structural changes: the page still registers the same requests in the same order with the same `next` behaviour; no handler lost; call graph from each handler reaches the same requests (advisory reachability from 1.6 plus a parsed handler inventory). |
| 6.4 | Guided recipes (catch policy, `Promise.all`, non-terminal `next`, rights batching) applied as agent-written diffs, materialized and shown to the developer for review before the write; each carries its targeted manual check. |
| 6.5 | Tests with a fake clio adapter: partial write, conflict mid-change-set, rollback after an intervening edit, compensation paths. |

## 7. Telemetry, docs and release

Release notes for the shared engine (PR-A) and the new skill (PR-D/E); `docs/` decision record for the shared
engine location (1.0).

## 8. Validation

| Check | How | Pass |
|---|---|---|
| Precision | CLI on the benchmark set; triage 50 `high`/`medium` findings by hand | ≥ 80% judged worth fixing |
| Corpus robustness | Corpus smoke over PackageStore | 0 crashes, 0 silently skipped sections |
| Parity with clio | Differential fixtures (2.6) on the pinned clio version | Same findings for shared rules, or each difference documented |
| Recipe correctness | Per-recipe positive/negative behavioural fixtures (3.5) | All green; negative cases make no edit |
| Apply safety | Fake-adapter tests (6.5) + on the stand: all mechanical proposals on 3 benchmark pages | Every write re-lints clean, no new Error finding, rollback restores byte-identical bodies |
| Designer round-trip | After apply, open the page in the Freedom UI designer, save without changes, re-read | Body unchanged, no designer-unsafe constructs introduced |
| Structural (PR-E) | 2 structural proposals (module extraction, dedupe) on the stand + targeted manual checks | Handler inventory unchanged, findings gone, manual checks pass |
| Migration unaffected | Migration goldens + one migration dry run | Identical output |

Benchmark set: pages built by the migration on the MbMigrationBench package (#293), the MbContract recorded bundles,
3–5 PackageStore pages with handler code, one hand-written page on the test stand that deliberately violates each
recipe's precondition and its negative case.

## 9. PR slicing, order and effort

1. PR-A shared engine (refactor) — 4–5 d
2. 2.0 interface contract, then PR-B CLI (4 d) and PR-C recipes (4–5 d) in parallel
3. PR-D skill: analyse + propose + apply mechanical + repository integration — 5–6 d
4. PR-E guided and structural apply with safeguards — 5–6 d
5. Validation (§8) and report on ENG-108326 — 3–4 d

Rough total: ~25–30 developer days (implementation 22–26 + validation 3–4). Not included: clio-side work if page-local
rules move into clio (§11).

## 10. Risks

| Risk | Mitigation |
|---|---|
| A "mechanical" edit changes behaviour | Narrow mechanical set (§3), preconditions with negative fixtures, everything else guided/structural with review and manual checks. |
| Partial multi-artifact writes | Change sets with baselines, checkpoints, write order and compensation (4.6, 6.1–6.2); structural apply only in PR-E. |
| Editing modules the developer does not own | Per-artifact ownership (4.2). |
| Opening a page consumes data | Side-effect classification, edit mode on a test record, explicit authorization (4.4). |
| Rules drift between toolkit and clio | Differential fixtures pinned to a clio version (2.6, §8); decision on moving page-local rules into clio (§11). |
| Noise erodes trust | Developer profile (2.4), "inspected scope" wording for unused exports (2.3), precision gate (§8). |
| Moving engine code breaks the migration skill | Location B by default, re-exports, byte-identical outputs, explicit test-layout updates, installed-artifact check. |

## 11. Open decisions

- Shared code location A vs B (1.0) — recommendation B.
- Skill name (working: `freedom-page-optimizer`).
- `handler-without-next` on custom requests handled by one page: keep the architecture rule (current default) or
  relax it for the developer profile.
- Whether page-local toolkit-only rules move into clio `PageBodyAstLinter` (separate clio PRs), leaving only
  cross-page rules in the toolkit.
- Whether UX findings from `creatio-ui-guidelines` stay report-only in this skill.
