# Freedom UI page optimizer — development plan

Jira: ENG-108326 (epic ENG-95286). Design: [freedom-page-optimizer.md](freedom-page-optimizer.md).
Status: plan rev. 3, 2026-12-01 — revised after two independent reviews (Codex) that verified rev. 1 and rev. 2
against the code on this branch and the clio 8.1.0.161 sources. This plan is authoritative for tiers, approval,
baselines and the write protocol; the design doc summarises it. Effort figures are rough estimates, not
measurements.

## 0. Prerequisites, contracts and ground rules

| # | Item | Why |
|---|---|---|
| 0.1 | PR #330 (integration branch → `main`) merged, together with #328/#329 and #293 | Every engine file this plan touches (`quality.mjs`, `designspec.mjs`, `migrate.mjs`, `codemap.mjs`, `engine.mjs`) is still moving there. Implementation branches start from `main` after that. |
| 0.2 | clio ≥ 8.1.0.161 on the developer machine | `validate-page` lints client modules and carries `handler-without-next`, `catch-discards-error`, `rights-read-not-batched`, `designer-readonly-binding` (clio #2012, #2019, #2024). |
| 0.3 | **clio prerequisite for module writes**: `update-client-unit-schema` gains an expected-checksum guard and an explicit target (schema UId / package) | At 8.1.0.161 it resolves the top layer by name and has neither a package selector nor a checksum (`ClientUnitSchemaUpdateTool.cs`). Until this ships, the optimizer never writes client modules: module changes stay proposals. Blocks PR-E only. |
| 0.4 | A Creatio stand with a test app and a designated test record per test page | The apply loop writes pages; it never runs against a shared or customer environment. |
| 0.5 | Benchmark set agreed (see §8) | Rule tuning and the apply loop need pages with real handler code; OOTB pages mostly have none (97 of 1239 in PackageStore 7.8.0). |
| 0.6 | Decision on page-local rule ownership (toolkit vs clio `PageBodyAstLinter`) **before** the developer profile is tuned | Tuning a second implementation without parity tests is the drift the reviews warned about. |

### Contracts frozen before PR-B and PR-C start (§2.0)

- **Input modes.** *Live* (clio `get-page` → the exact **editable** body, its target identity and
  `editable.checksum`) is the only mode that can propose exact edits and apply. *Offline* (saved `bundle.json`,
  raw `body.js`, folders) is **analysis only**: findings and briefs, no applicable diffs, because a merged bundle does
  not map back to the editable body.
- **Finding identity.** `id` = hash(rule, artifact identity, normalized snippet, **occurrence index** of that
  snippet in the artifact); `sourceHash` of the artifact; `spans` = zero, one or several offset ranges into the
  ORIGINAL editable body. Findings with zero spans (grouped, synthetic, config-derived without offsets) are never
  mechanically applicable.
- **Proposal identity and approval.** A proposal references finding ids, artifact `sourceHash`es and a diff hash.
  **Every proposal is approved individually** (the developer's decision); there is no approval by tier. If a
  proposal is recomputed and its diff hash changes, the approval lapses and is asked again.

### Ground rules for every PR

- Migration **outputs** (plan, verify rows, `migration-result.md`) stay byte-identical unless the PR says otherwise.
  Test implementations that assert source layout change explicitly and are named in the PR.
- The migration `SKILL.md` does not grow (95 000-byte budget, ~2 bytes headroom).
- Zero npm dependencies in shipped code; acorn stays vendored with its integrity pins and licence.
- `pytest tests/`, `npm test` (engine), eslint and the vendor audit green locally before every push; comment
  hygiene applies to `skills/`, `references`, `engine-tests/`.
- Lint findings are evidence for a proposal, never proof that a change preserves behaviour.
- Each apply PR carries its own safety tests in its exit criteria; no PR writes to a stand on the strength of tests
  that land later.

## 1. PR-A — shared page-quality engine (behaviour-neutral refactor)

Goal: one lint engine used by the migration skill and, later, the optimizer. ~4–5 days.

### 1.0 Location and dependency map (first commit)

1. **Location.** Recommendation **B**: the shared modules stay in `skills/classic-to-freedom-migration/engine/`,
   made migration-agnostic; the optimizer imports them by relative path. Option **A**
   (`skills/_shared/page-quality/`) needs the full vendor move (1.7) and proof that `_`-prefixed folders ship at
   runtime. Either way an **installed-artifact check** (install through the release / installer path for Claude,
   Codex, Cursor, Copilot and import from the installed copy) decides; manifest inspection is not enough.
2. **Dependency/export map.** A script lists, for every shared symbol, its private helpers and module-level state;
   committed as a table in the design doc. Known items:
   - `engine.mjs`: `WALK_SKIP_KEYS` (for `pushChildren`), the vendor-integrity state `__vendorCheck` /
     `__acornParse` and its test seam — exactly one parser state, whichever module owns it;
   - `conventions.mjs`: `isStringLiteral`, `IDENT_RE`, `paramName`, `pairSlots`, `depSlots`, `isFunctionNode`,
     `referenceCall`, `destructuredReferences`, `objectReexports`, `topLevelReexports`, `entryRequest`,
     `handlerRequests`, `registeredNames`, and for the GUID index `guidIndexOf`, `moduleGuids`, `factoryVars`,
     `factoryAssignments`, `memberChain`, `walkValue`, `childEntries`, `readModule`, `moduleIssue`;
   - `designspec.mjs` (advisory reachability): `calledMembers`, `closingParen`, the string/comment scanners, the
     regex constants (`NOT_IN_WORD`, `IDENT`, `PLATFORM_REQUEST_PREFIX`), `esc`;
   - `nearcopy.mjs` imports `./engine.mjs`, so it moves only together with the AST slice.
3. **Consumer harness.** PR-A has no optimizer yet, so it adds a small consumer harness under
   `engine-tests/page-quality/` that imports every shared symbol through the path the optimizer will use; the
   import-smoke test runs it next to the migration entry points.

### 1.1–1.8 Steps

| Step | Work | Files |
|---|---|---|
| 1.1 | AST slice of `engine.mjs` → `ast.mjs`: `getAcornParse` + vendor gate state, `findDefineCall`, `findFactoryReturn`, `parseDefineModule`, `parseJsExpression`, `stringSlots`, `walkAstBounded` (+ `MAX_WALK_NODES`, `MAX_WALK_DEPTH`), `WALK_SKIP_KEYS`, `pushChildren`, `childNodesOf`, `staticPropKey`, `isFnNode`, `isFunction`, `lineOf`, `endLineOf`. `engine.mjs` re-exports them. **Even under B** the mapper golden that inspects `engine.mjs` for the gated parser load (`run-mapper.mjs`, the gated-load assertions) is retargeted to `ast.mjs`. | `engine.mjs`, `ast.mjs`, `run-mapper.mjs` |
| 1.2 | `nearcopy.mjs` re-pointed to `ast.mjs`. | `nearcopy.mjs` |
| 1.3 | `conventions.mjs` split: pure bundle readers (`GUID_RE`, `NAME_KINDS`, `DEFAULT_REQUEST_PREFIX`, `MODULE_SCHEMA_NAME`, `normalizePrefix`, `prefixesOf`, `bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, GUID index over a plain `Map`) with their private helpers → `bundle.mjs`; manifest-bound functions stay; `conventions.mjs` re-exports the moved names for its importers (`mapper.mjs`, `assemble.mjs`, `designspec.mjs`, `tasks.mjs`, `migrate.mjs`, `codemap.mjs`, `quality.mjs`). | `conventions.mjs`, `bundle.mjs` |
| 1.4 | `quality.mjs` keeps its positional API: `lintPageQuality(entry, thresholds, constantsGuids, { listPage, planCodes })` — `planCodes` joins the **existing** fourth options bag; `lintModuleQuality(name, src, thresholds, constantsGuids, { planCodes })` and `lintRunQuality(pages, thresholds, constantsGuids, modules, external, wholeRun, created, { planCodes })` take a trailing options bag, wired through both run-lint paths (the module-lint loop and the per-page loop). Default `planCodes: true` keeps migration output. Migration decisions stay in verify (`designspec.mjs` `codeQualityRows` / `resolveQualityVk`). A `lintPage(entry, options)` adapter also accepts **config-only** entries (today `lintPageQuality` returns `null` when no code section is present). | `quality.mjs` |
| 1.5 | Break the `codemap.mjs` ↔ `designspec.mjs` cycle: `esc` → tiny shared util; the `codemap.mjs` CLI gets its own entry reader instead of `verifyCtx`. | `codemap.mjs`, `designspec.mjs` |
| 1.6 | `importClosure` (`codemap.mjs`) stays **private** with today's migration behaviour. The optimizer gets its own `dependencyGraph(entry, readBody)` in PR-B (2.2). `walkModuleCalls` is extracted only as an advisory reachability helper behind `{ modules, aliases }`; never used to read modules or to argue behaviour is preserved. | `codemap.mjs`, `modulewalk.mjs` |
| 1.7 | **Vendor and test consumers** — complete list, all updated in one commit when a path moves (location A), and checked for location B: `engine.mjs` (parser loader import and vendor path), `verify-vendor.mjs` and `verify-vendor-upstream.mjs` (default paths), engine `package.json` test scripts, `run-mapper.mjs` goldens, `run-infra.mjs` (`VENDOR`, the named exports it imports, the CLI it executes), `.github/workflows/pr.yml`, `scripts/audit-vendored-acorn.mjs`, `eslint.config.mjs`, root `package.json` (coverage exclusions), `.sonarcloud.properties` (comment + `sonar.exclusions`). Under A: move `acorn.cjs`, `acorn-LICENSE.txt`, `provenance.json`, `verify-vendor*.mjs` together and keep CLI wrappers and named exports at the old paths. | vendor, CI, configs, tests |
| 1.8 | New runner `engine-tests/page-quality/run.mjs` added to the engine `package.json` `test` script, to every CI invocation list (cross-platform jobs included) **and** to `run-infra.mjs`'s required-runner list. Update the `run-mapper-quality.mjs` source-layout assertion (`quality.mjs imports only engine siblings`) explicitly. | engine-tests, CI |

Exit criteria: migration goldens and verify output byte-identical; `npm test`, `pytest tests/`, eslint, vendor
audit green; migration `SKILL.md` bytes unchanged; consumer harness and installed-artifact import check green.

## 2. PR-B — analysis CLI

Goal: `page-quality.mjs` analyses a Freedom page and its dependency graph. ~4–5 days.

| Step | Work |
|---|---|
| 2.0 | Freeze the contracts from §0 (input modes, finding identity, proposal identity) as a JSON schema + doc, reviewed before PR-B and PR-C proceed in parallel. Recipe ids come from a catalog stub; unknown rule → `report-only`. |
| 2.1 | Live input: the editable body + target identity + checksum saved by the skill. Offline input: `bundle.json`, raw `body.js` (`SCHEMA_*` markers), folders — analysis only. **Non-executing normalization** of config sections: parse as a JS expression; literal-only trees (objects, arrays, single/double-quoted strings, numbers, booleans, null, template literals without expressions) become values with an offset map; anything else yields a `section partially analysed` diagnostic — never a silent skip, never `eval`. |
| 2.2 | `dependencyGraph(entry, readBody)`: nodes for every module, edges classified as **static slot**, **dynamic slot** (kept, today `parseDefineModule` drops it from `deps`), **text-fallback** (from `bundleDeps`), **convention-only** candidate (`<Schema>Module`), **platform** (excluded); per node: `read` / `missing` / `unreadable`. The report lists every non-`read` node. |
| 2.3 | `--scope <dir>` adds sibling pages for cross-page rules. No implicit `wholeRun`: `unused-module-export` = "not referenced in the inspected scope"; promoted only when the developer declares the scope complete for that module (owner + all consumers), and even then report-only. |
| 2.4 | Developer severity profile (`high` / `medium` / `low` / `info`, no "blocking"), tuned only after decision 0.6: `plan-code-in-comment` off unless `--include-agent-codes`; `guid-literal-data-reference` in `viewConfig` lookup defaults → `info`; `page-without-module` → `medium` above a handler-size threshold; `handler-without-next` keeps the architecture rule (custom requests pass `next` too) at `medium`. |
| 2.5 | Output: `findings.json` (contract §0) + `findings.md`. Exit codes: 0 no findings ≥ medium, 2 findings, 1 unreadable input. |
| 2.6 | Tests: 5–8 raw bodies with handler code (`OAuthClientAppEditPage`, `SegmentResumeModalPage`, `SysDataSegment_FormPage`), a single-quoted / non-JSON config body, a config-only page, a body with a repeated snippet (occurrence ids), a dynamic-dependency module; MbContract bundles and module-lint sets; golden `findings.json`; corpus smoke (not in CI) over PackageStore asserting no crash and no silently skipped section; **differential fixtures vs clio `validate-page`** pinned to a clio version. |

## 3. PR-C — recipes and proposal engine

Goal: every finding maps to a proposal with an honest tier. ~4–5 days.

### Tiers

| Tier | Meaning | Applied in |
|---|---|---|
| **mechanical** | One page artifact, exact edit at known spans, behaviour-preserving under stated preconditions | PR-D |
| **guided** | One page artifact, agent-written change against a recipe that may change control flow, return value or error policy; the concrete diff is shown before approval; needs a targeted check | PR-E |
| **structural** | Several artifacts (module created/changed, dependencies, other pages) | PR-E, after prerequisite 0.3 |
| **report-only** | No recipe, or not applicable in the current input mode | never |

### Recipe catalog (initial)

| Rule | Tier | Precondition / note |
|---|---|---|
| `plan-code-in-comment` (only with `--include-agent-codes`) | mechanical | Comment-only edit. |
| `guid-literal-data-reference` | mechanical only if the page already binds the module through a **static AMD slot** (proved by `dependencyGraph`), the module **exports** a constant with that exact value, and the export is stable (owned module or platform constant) | Otherwise structural. Non-exported constants never qualify. Changing an existing shared export needs consumer coverage (2.3) first. |
| `handler-without-next` — any position, **including the last statement** | guided | Returning `next?.handle(request)` changes the handler's return value (`undefined` → the next handler's result); a non-terminal call needs "capture, continue, return at the end". Fixtures include `try`/`finally`. |
| `catch-log-only`, `catch-discards-error` | guided | Error-policy change; the recipe states the caller contract and the check. |
| `sequential-independent-awaits` | guided, proposed only with evidence of independent effects | The detector only checks that a later statement does not read an earlier load result; it accepts any `.load` and ignores mutations. Fixtures: mutation between loads, shared receiver, rejection order. |
| `paged-read-loop`, `unchecked-write-result`, `rights-read-not-batched` | guided | |
| `designer-readonly-binding` | report-only (with guidance text) | Fix depends on what the designer should own; no safe default. |
| `function-too-long`, `handler-too-many-nested-functions`, `page-without-module` | structural | Move logic into `<PageSchema>Module` (create or extend, `SCHEMA_DEPS` / `SCHEMA_ARGS`). |
| `duplicate-function-*`, `duplicate-handler-across-pages`, `shared-value-in-two-modules`, `wrapped-call-inlined` | structural | Extract the shared implementation; **never merge handlers** — each feature keeps its handler, order, conditions and `next` path. |
| `numeric-comparison-type`, `widget-filter-pinned-record`, `generated-id-not-unique`, `request-without-sender`, `unused-resource-string`, `unused-module-export`, any uncatalogued rule | report-only | |

### Steps

| Step | Work |
|---|---|
| 3.1 | `references/recipes.md` + `recipes.mjs`: tier, preconditions, target shape (page-code-architecture rules 1–6, clio-knowledge `page-schema` guides via `get-guidance`), verification predicate, required targeted check. |
| 3.2 | Mechanical transforms as edits at finding `spans` on the editable body (formatting kept), idempotent; precondition failure → no edit, tier downgraded with the reason. |
| 3.3 | Staleness: after any applied proposal the artifact is re-analysed; proposals whose `sourceHash`, spans or diff hash changed become `stale`, are recomputed and need approval again. Spans of proposals in one repair group must not overlap. |
| 3.4 | `proposals.md`: `P1..Pn` ranked by severity × reach; tier, artifacts, concrete diff (mechanical and guided) or brief + later materialized diff (structural), risk note, required checks, status (`proposed` / `approved` / `applied` / `skipped` / `failed` / `stale`). |
| 3.5 | Per-recipe positive and negative behavioural fixtures, including `await next?.handle(request); await post(request);`, terminal `next` with `try`/`finally`, mutation / shared receiver / rejection order for loads. |

## 4. PR-D — the skill: analyse, propose, apply mechanical page edits

Goal: `skills/freedom-page-optimizer/` (working name). ~6–7 days.

### 4.1 Layout and run folder

`SKILL.md` (router), `agents/openai.yaml`, `references/{analyse,propose,apply,change-sets,layers-and-packages,runtime-checks,report}.md`.
Run folder `.freedom-page-optimizer/<Schema>/<timestamp>/`: `original/` (each artifact as read: editable body,
target identity, checksum, package), `findings.json`, `proposals.md`, `changesets/`, `worklog.md`, `report.md`.
Never reuse `.clio-pages/` (`get-page` overwrites it).

### 4.2 Ownership — per artifact

For the page layers (`get-page-hierarchy`) and every module node of `dependencyGraph`: package, editable by the
developer or not, package dependencies, known consumers in the inspected scope. A foreign or OOTB page layer is
read-only; a change there goes into a replacing schema in a package the developer names
(`package-choice-required`). Modules are never written in PR-D.

### 4.3 Analyse

PR-B CLI in live mode; `validate-page` on the UNCHANGED editable body records **baseline** Error findings (a page
already blocked by clio); UX lens through `creatio-ui-guidelines` (loaded by skill name) as a separate,
report-only section.

### 4.4 Runtime-check safety

- **Freedom open-effect classifier** (new; the migration's `writesOnOpen` covers only Classic hooks `init`,
  `onEntityInitialized`, `onRender`): follow the page's lifecycle requests (`crt.HandleViewModelInitRequest`,
  `crt.HandleViewModelResumeRequest`, attribute-change handlers fired on load) through the handler chain across
  layers and into modules; a reached save / insert / update / delete / process start is a **known write**;
  unresolved paths (unread module, dynamic call) are **unknown**.
- Known or unknown open-time effects → the developer's explicit authorization before any open. Same policy for
  baseline, candidate and Designer checks.
- Forms open only in edit mode on the **test record the developer designated** (0.4); never a record picked
  automatically.
- A comparable baseline is mandatory for any "no regression" claim; otherwise `unverified`.
- List pages (`page-smoke` cannot open them): runtime `unverified` — a recorded decision, not an omission.
- `page-smoke` is a smoke signal; every guided or structural proposal lists its targeted manual check.

### 4.5 Propose and approve

`proposals.md` from PR-C. Each proposal approved individually and recorded in `worklog.md` with its diff hash.

### 4.6 Apply — page writes only

Per approved proposal, `changesets/P<n>.json`: target identity (schema UId, package UId), the **pre-proposal**
editable body and checksum, the new body, write mode, checkpoint.

1. Re-read the editable body; stop if body or checksum differ from the pre-proposal state.
2. Build the candidate offline; it must pass clio's default validation: **no Error finding at all** (clio rejects a
   body that still carries one). A page with baseline Errors is changed only through a **repair group**: several
   individually approved proposals, non-overlapping spans, written as one change set whose candidate clears every
   blocking Error.
3. `update-page` in **replace** mode with explicit target and `editable.checksum`, `dry-run` first, then the write.
   Never `append` for handler changes (append de-duplicates handlers by request).
4. Uncertain outcome (timeout, transport error): re-read and classify `written` / `not written` / `unknown`;
   `unknown` stops the run.
5. Re-read, re-lint: target finding gone, nothing new; record the post-write body and checksum as the proposal's
   **last confirmed write**.
6. Runtime check per 4.4; re-analyse; mark stale proposals.

Stops and asks on conflict, `package-choice-required`, a new Error finding, a runtime regression or a checksum
mismatch.

### 4.7 Rollback

Per proposal, in reverse order: restore the proposal's **pre-proposal** body only if the current body still equals
that proposal's last confirmed write; otherwise stop (edited since). Earlier successful proposals are kept. A
pre-proposal body that clio now rejects (it carried a baseline Error) cannot be restored through `update-page`; the
skill says so **before** a repair group is approved and keeps the body in `original/` for a manual restore.

### 4.8 Report

Found / applied / skipped (reason) / stale / remaining; baseline vs final Error findings; runtime checks
`verified` / `unverified`; manual checks left to the developer.

### 4.9 Exit criteria of PR-D (before any stand write ships)

- Fake clio adapter tests: single-artifact write, checksum conflict, uncertain outcome, rollback after an
  intervening edit, repair group that does / does not clear all Errors.
- Unchanged-section assertions: an applied proposal changes only its spans.
- On the stand: all mechanical proposals on 3 benchmark pages; Designer round-trip (open in the designer, save
  without changes, re-read: body unchanged); runtime checks per 4.4.

## 5. PR-D (cont.) — repository integration

| Step | Work |
|---|---|
| 5.1 | Frontmatter: `name` = folder, `description` ≤ 1024 bytes, strict YAML (`tests/test_frontmatter_yaml.py`). Routing: `creatio-ui-guidelines` triggers on any creation, editing or review of a Freedom page; the optimizer owns code analysis/refactoring of an existing page and loads the guidelines as an overlay. Load-bearing substrings in `LOAD_BEARING_DESCRIPTION_SUBSTRINGS` (`tests/test_release_structure.py`); representative routing prompts as a documented check. |
| 5.2 | Telemetry under the existing `app-maintenance` value: register the skill in `SKILL_WORKFLOWS` (`tests/test_product_telemetry_contract.py`) and map the stages — analysis, proposal, approval, apply, rollback — including analyse-only runs, per `context/product-telemetry.md` and clio `get-tool-contract`. |
| 5.3 | README skills table, release notes, `agents/openai.yaml`; installed-artifact check for the skill. |
| 5.4 | pytest structure tests for the skill (references exist, links resolve, no ticket keys in shipped text). |

## 6. PR-E — guided and structural apply

Needs prerequisite 0.3 for any module write. ~6–7 days.

| Step | Work |
|---|---|
| 6.1 | Guided proposals: agent-written diff on the page, materialized and reviewed before approval; same write protocol as 4.6; targeted manual check recorded. |
| 6.2 | Multi-artifact change sets: module create/extend with the guarded module write (0.3), `SCHEMA_DEPS` / `SCHEMA_ARGS` edits, package dependency checks, write order (module before the page that imports it), checkpoint per artifact, last-confirmed-write per artifact. |
| 6.3 | Compensation for every partial failure and uncertain outcome: created schemas, dependency edges, resource changes; module created but page write failed → delete the module or keep it unused (developer's choice, reported); page written but checks failed → restore page, then module. |
| 6.4 | Structural verification: concrete diffs reviewed before approval; handler inventory per request — order, conditions and `next` paths — unchanged; advisory reachability (1.6) shows the same requests reached. |
| 6.5 | Exit criteria: fake-adapter multi-artifact tests (partial write, conflict mid-change-set, compensation, rollback after an intervening edit) and 2 structural proposals on the stand with their manual checks. |

## 7. Docs and release

Release notes for PR-A and the skill; `docs/` decision record for the shared engine location (1.0).

## 8. Validation (after PR-D and PR-E)

| Check | How | Pass |
|---|---|---|
| Precision | CLI on the benchmark set; triage 50 `high`/`medium` findings by hand | ≥ 80% judged worth fixing |
| Corpus robustness | Corpus smoke over PackageStore | 0 crashes, 0 silently skipped sections |
| Parity with clio | Differential fixtures on the pinned clio version | Same findings for shared rules, or each difference documented |
| Recipe correctness | Per-recipe fixtures (3.5) | All green; negative cases make no edit |
| Apply safety | PR-D and PR-E exit criteria re-run on the full benchmark | Every write re-lints clean; rollbacks restore byte-identical bodies |
| Migration unaffected | Migration goldens + one migration dry run | Identical output |

Benchmark set: pages built by the migration on MbMigrationBench (#293), the MbContract recorded bundles, 3–5
PackageStore pages with handler code, one hand-written page on the test stand that exercises each recipe's
precondition and negative case.

## 9. Order and effort

1. Decisions 0.6 and 1.0; PR-A shared engine — 4–5 d
2. Contracts (2.0); then PR-B (4–5 d) and PR-C (4–5 d) in parallel
3. PR-D skill + mechanical page apply + its safety tests + repository integration — 6–7 d
4. clio prerequisite 0.3 (separate clio PR) — 2–3 d, can run in parallel with PR-B..D
5. PR-E guided and structural apply with safeguards — 6–7 d
6. Validation (§8) and report on ENG-108326 — 3–4 d

Rough total: ~29–36 developer days (toolkit 24–29 + clio 2–3 + validation 3–4).

## 10. Risks

| Risk | Mitigation |
|---|---|
| A "mechanical" edit changes behaviour | Mechanical set limited to comment cleanup and proven constant substitution; everything that can change a return value, control flow or error policy is guided with a reviewed diff. |
| Partial or uncertain writes | Pre-proposal baselines, checksum-guarded replace writes, outcome classification, per-proposal rollback (4.6–4.7); multi-artifact only in PR-E with compensation. |
| Module writes without a conflict guard | No module writes until clio prerequisite 0.3. |
| Opening a page consumes data | Freedom open-effect classifier, unknown = authorization, designated test record (4.4). |
| Rules drift between toolkit and clio | Decision 0.6 first, differential fixtures pinned to a clio version. |
| Noise erodes trust | Developer profile, "inspected scope" wording, precision gate. |
| Moving engine code breaks the migration skill | Location B by default, re-exports, complete consumer list (1.7), byte-identical outputs, consumer harness. |

## 11. Open decisions

- Page-local rule ownership: toolkit vs clio (0.6).
- Shared code location A vs B (1.0) — recommendation B.
- Skill name (working: `freedom-page-optimizer`).
- `handler-without-next` on custom requests handled by one page: keep the architecture rule (default) or relax it
  for the developer profile.
- Whether UX findings from `creatio-ui-guidelines` stay report-only in this skill.
