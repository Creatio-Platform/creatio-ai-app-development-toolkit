# Freedom UI page optimizer — development plan

Jira: ENG-108326 (epic ENG-95286). Design: [freedom-page-optimizer.md](freedom-page-optimizer.md).
Status: plan rev. 12, 2026-12-11. Rev. 1–4 followed three independent reviews (Codex) that verified the plan
against the code and the clio 8.1.0.161 sources; rev. 4 narrowed what PR-D may write to what clio 8.1.0.161 can
guard and moved the rest behind named clio prerequisites. Rev. 5 and rev. 6 follow the PR reviews: rev. 5 added
`runtime-rules.mjs` to the shared engine map, clio prerequisite 0.9 and PR-F for replacing schemas (AC4); rev. 6
binds PR-F approvals to the new layer, keeps the exclusivity precondition for PR-F, feeds parent-layer bodies into
live analysis (AC1), says when a structural brief becomes an approvable proposal, makes list pages and pages
without a runtime baseline analysis-only (AC3, clio prerequisite 0.10) and records the AC2 scope note for offline
and report-only results. Rev. 7 runs the runtime-check gate before the first write of PR-E2 and PR-F (module write,
replacing-schema create), pins the parent layer through a replacing-layer edit (AC4), and keeps chart-bearing
`viewConfigDiff` spans analysis-only until clio can preview the persisted body of a replace. Rev. 8 stops a write whose
read-back differs in a recorded state instead of rolling it back (4.6 step 7 now agrees with the 4.7 precondition)
and extends clio prerequisite 0.3 to a guarded module create in a named package (PR-E2). Rev. 9 adds `proposals.json` and
`approvals.json` to the run folder and names the steps that write them (3.4, 4.5), makes the 4.6 step-5 read-back
check byte equality only, and lists which 4.2 preconditions a replacing-layer write replaces and which carry over
(6c.3), and links the clio ticket for prerequisite 0.9 (ENG-109662). Rev. 10 records what clio has shipped since
8.1.0.161: 0.7 stays open for an atomic conditional save, because ENG-108457 shipped only the non-atomic opt-in
`require-checksum`, which every write now passes while exclusivity stays; 0.3 is split into the shipped guarded
module write and the still-open guarded create; 0.8 is shipped and gates PR-F too. It limits the PR-F guarded
delete to the create, so the first write into a new layer follows 4.6 step 7 and 4.7 unchanged, and states that a
step-6 failure rolls back before the run stops and asks. Rev. 11 quotes the AC2 scope note of ENG-108326 word for word in §0; the note in Jira now also
covers live structural briefs until PR-E2 materializes them. Rev. 12 makes a page with chart widgets analysis-only as a
whole, because clio's before-save preprocessing re-serializes its `viewConfigDiff` even for a handler-only edit
(4.2); verifies every page a structural change set affects, each against its own baseline (6b.0, 6b.2); and requires
the exclusivity declaration for a replacing layer before its create, covering it through compensation, because the
guarded delete of 0.8 is not atomic (6c.2). This plan is authoritative for tiers, approval,
baselines and the write protocol; the design doc summarises it. Effort figures are rough estimates, not
measurements.

## 0. Prerequisites, contracts and ground rules

| # | Item | Why |
|---|---|---|
| 0.1 | **Satisfied.** PR #330 (integration branch → `main`) merged, together with #328/#329 and #293 | Implementation branches start from `main`; the engine claims in this plan are checked against `main`. |
| 0.2 | clio ≥ 8.1.0.161 on the developer machine; ≥ 8.1.0.165 for any write (`require-checksum`, 0.7), ≥ 8.1.0.166 for module writes (0.3) | `validate-page` lints client modules and carries `handler-without-next`, `catch-discards-error`, `rights-read-not-batched`, `designer-readonly-binding` (clio #2012, #2019, #2024). |
| 0.3 | **clio prerequisite for module writes** (ENG-108458). **Guarded module write — shipped** in clio 8.1.0.166: `update-client-unit-schema` takes `checksum`, `target-schema-uid`, `target-package-uid` and `require-checksum`, and `get-client-unit-schema` returns the package UId and checksum. **Guarded module create — still open**: create a client unit schema in a package the developer names, refused when a schema with that name already exists in any package or layer of the environment, then read that exact schema back by UId. `create-client-unit-schema` takes a package name, refuses a name it finds in a separate query before the save and returns the new schema UId (`get-client-unit-schema --schema-uid` reads it back); since 8.1.0.166 it also returns a `checksum` read in a separate request after the save, which is informational only. The name refusal is not tied to the save itself — the same gap as 0.7 | At 8.1.0.161 the write resolved the top layer by name with neither a package selector nor a checksum (`ClientUnitSchemaUpdateTool.cs`); a checksum or UId guard cannot apply to a module that does not exist yet, so the create needs its own guard. Until the guarded create ships, the optimizer never writes or creates client modules: module changes stay proposals. Blocks PR-E2. |
| 0.7 | **clio prerequisite for non-exclusive targets** (no clio ticket yet): an **atomic** server-side checksum-conditional page save. ENG-108457 (clio 8.1.0.165) shipped only part of it: the opt-in `require-checksum` of `update-page`, which refuses a save without a checksum (`checksum-missing`) or with a blank server checksum (`checksum-unavailable`) and reads the checksum again right before the save; clio documents it as **not atomic**, because Creatio's `SaveSchema` takes no precondition (`PageSyncTool.cs`, `PageUpdateOptions.cs`) | At 8.1.0.161 `update-page` compared the checksum and then saved in a separate call, and a blank server checksum turned the check off ("fail open"). `require-checksum` narrows that window but does not close it: every PR-D write passes it (4.2, 4.6 step 3), and until an atomic conditional save ships PR-D writes only to an exclusive test target (4.2). |
| 0.8 | **clio prerequisite for structural compensation** (ENG-108459) — **shipped** in clio 8.1.0.163: `delete-schema` takes `schema-uid`, `package-name` and `checksum` and refuses before the delete on any mismatch (the checksum check fails closed). The guard is **not atomic**: clio selects the layer and compares its checksum, then sends the delete in a separate request (`DeleteSchemaCommand.cs`), so an edit in between is not caught; `update-page` `remove-resources` removes page resource keys in the same checksum-guarded save | At 8.1.0.161 `delete-schema` (remote) deleted by name with no identity or checksum precondition (`DeleteSchemaTool.cs`), and page resource entries were carried forward by a body-only restore (`ResourceStringHelper.cs`). Compensation uses only these guarded calls, and deletes only a schema the developer declared exclusive from before its create through its compensation (6b.1, 6c.2) — a declared reservation, not a server-enforced one, as for writes until 0.7. Blocks PR-E2 and PR-F (both need clio ≥ 8.1.0.163). |
| 0.9 | **clio prerequisite for replacing schemas** ([ENG-109662](https://creatio.atlassian.net/browse/ENG-109662)): create a replacing page schema in a package the developer names, refused when that package already holds a layer of the page, guarded by the parent layer's identity and checksum, and read that exact layer back (`get-page` by schema UId / package) | `get-page` cannot read a chosen layer and returns a generated empty body when the resolved package has none (4.2). Until this ships, changes to read-only layers stay proposals. Blocks PR-F. |
| 0.10 | **clio prerequisite for list pages** ([ENG-109327](https://creatio.atlassian.net/browse/ENG-109327)): a `page-smoke` list-page mode that opens the `#Section/<page>` route | At 8.1.0.161 `PageSmokeRunner` builds only `#Card/` routes (`BuildCardUrl`), so a list page has no runtime check after a write (AC3). Until this ships, list pages are analysis-only (4.2); once it ships, they become eligible for apply under the same gate. Pages without a runtime baseline stay analysis-only regardless. |
| 0.4 | A Creatio stand with a test app and a designated test record per test page | The apply loop writes pages; it never runs against a shared or customer environment. |
| 0.5 | Benchmark set agreed (see §8) | Rule tuning and the apply loop need pages with real handler code; OOTB pages mostly have none (97 of 1239 in PackageStore 7.8.0). |
| 0.6 | Decision on page-local rule ownership (toolkit vs clio `PageBodyAstLinter`) **before** the developer profile is tuned | Tuning a second implementation without parity tests is the drift the reviews warned about. |

### Contracts frozen before PR-B and PR-C start (§2.0)

- **Input modes.** *Live* (clio `get-page` → the exact **editable** body, its target identity and
  `editable.checksum`) is the only mode that can propose exact edits and apply. `get-page` writes to the clio
  host's `.clio-pages/<schema>/` and overwrites it on the next read, so the skill copies `body.js`, `bundle.json`
  and `meta.json` into its run folder right after the read and works only from that copy. *Offline* (saved `bundle.json`,
  raw `body.js`, folders) is **analysis only**: findings and briefs, no applicable diffs, because a merged bundle does
  not map back to the editable body.
- **Finding identity.** `id` = hash(rule, artifact identity, normalized snippet, **occurrence index** of that
  snippet in the artifact); `sourceHash` of the artifact; `spans` = zero, one or several offset ranges into the
  ORIGINAL editable body. Findings with zero spans (grouped, synthetic, config-derived without offsets) are never
  mechanically applicable.
- **Proposal identity and approval.** A proposal references finding ids, artifact `sourceHash`es and a diff hash.
  **Every proposal is approved individually** (the developer's decision); there is no approval by tier. If a
  proposal is recomputed and its diff hash changes, the approval lapses and is asked again.
- **Persisted handoff for resume.** `proposals.json` holds each proposal's payload (finding ids, target identity,
  pre-proposal `sourceHash`, the full diff, diff hash); `approvals.json` holds each approval (proposal id, diff hash,
  time). A resumed run applies a proposal only when its stored diff hash, the approval's diff hash and a freshly
  recomputed diff hash all match.
- **Parent pin for replacing layers (PR-F).** A proposal whose target is a replacing layer also records the parent
  layer it is based on (schema UId, package UId, checksum); the approval covers that pin, and a changed parent lapses
  the approval like a changed diff hash (6c.3).

### Scope decisions (Alex, 2026-12-08)

- **AC2 scope note.** The AC2 of ENG-108326 records this note word for word (decided 2026-12-08, structural briefs
  added 2026-12-10): "offline results (a saved bundle.json or body.js) and report-only results carry no before/after
  code. Offline mode yields findings and briefs only, because a merged bundle does not map back to the editable body;
  report-only rules have no fix recipe. A live structural finding yields a brief with no before/after code until its
  concrete diff is materialized against the exact live targets (PR-E2); only then does it become a before/after
  proposal that can be approved. Live mechanical and guided findings carry their before/after code." In this plan the
  materialization is 3.4 and 6b.3.
- **AC3 runtime-check gate.** A proposal is written only when a runtime check is available for its page: a form
  page with a runtime baseline captured before the write (4.2, 4.4). List pages are analysis-only until clio
  prerequisite 0.10 (ENG-109327) ships; pages without a baseline stay analysis-only regardless.

### Ground rules for every PR

- Migration **outputs** (plan, verify rows, `migration-result.md`) stay byte-identical unless the PR says otherwise.
  Test implementations that assert source layout change explicitly and are named in the PR.
- The migration `SKILL.md` does not grow (95 000-byte budget, 15 bytes headroom).
- Zero npm dependencies in shipped code; acorn stays vendored with its integrity pins and licence.
- `pytest tests/`, `npm test` (engine), eslint and the vendor audit green locally before every push; comment
  hygiene applies to the shipped folders and the golden runners (`tests/test_comment_hygiene.py`).
- Lint findings are evidence for a proposal, never proof that a change preserves behaviour.
- Each apply PR carries its own safety tests in its exit criteria; no PR writes to a stand on the strength of tests
  that land later.
- The AC3 runtime-check gate (4.2, 4.6 step 0) runs before the **first mutation of any artifact** made on a page's
  behalf — a page write, a module write (PR-E2) or a replacing-schema create (PR-F). A page that fails the gate
  stays analysis-only and nothing is written.

## 1. PR-A — shared page-quality engine (behaviour-neutral refactor)

Goal: one lint engine used by the migration skill and, later, the optimizer. ~4–5 days.

### 1.0 Location and dependency map (first commit)

1. **Location.** Recommendation **B**: the shared modules stay in `skills/classic-to-freedom-migration/engine/`,
   made migration-agnostic; the optimizer imports them by relative path. Option **A**
   (`skills/_shared/page-quality/`) needs the full vendor move (1.7) and proof that `_`-prefixed folders ship at
   runtime. Either way an **installed-artifact check** (install through the release / installer path for Claude,
   Codex, Cursor, Copilot and import from the installed copy) decides; manifest inspection is not enough.
   **Resolved: B.** The installer ships whole directories (`plugin_runtime` in `.release-manifest.json`): Claude and
   Codex install the plugin through the marketplace and Cursor through `copy_plugin_runtime_surface`; the per-skill
   copy (`copy_skill_directories`) has no caller. A relative import between skill folders therefore holds in every
   install path, and `tests/test_shared_page_quality_install.py` imports the shared set from the copy the Cursor path
   makes.
   **Superseded by A** when the layered source tree (APD-19467) landed on `main`: an engine folder has one name in
   `toolkit/engines/` and another in the plugin, so a relative import into the migration engine holds in only one of the
   two trees. The shared modules, the vendored parser and `platform-surface.json` are in
   `toolkit/engines/_page-quality/engine/` (installed as `skills/_page-quality/engine/`), and the install test runs both
   consumers from the plugins `installer/build_plugin.py` builds. Paths in this plan that start with `skills/` or
   `engine-tests/` name the layout of the time: the engines are now under `toolkit/engines/<engine>/engine/`, their
   goldens under `toolkit/engines/<engine>/tests/`, and the skill under `toolkit/skills/freedom-page-optimizer/`.
2. **Dependency/export map.** This section is the one place for the map: PR-A's first commit adds a script that
   lists, for every shared symbol, its private helpers and module-level state, and replaces the list below with the
   script's table. Known items:
   - `engine.mjs`: `WALK_SKIP_KEYS` (for `pushChildren`), the vendor-integrity state `__vendorCheck` /
     `__acornParse` and its test seam — exactly one parser state, whichever module owns it;
   - `conventions.mjs`: `isStringLiteral`, `IDENT_RE`, `paramName`, `pairSlots`, `depSlots`, `isFunctionNode`,
     `referenceCall`, `destructuredReferences`, `objectReexports`, `topLevelReexports`, `entryRequest`,
     `handlerRequests`, `registeredNames`, and for the GUID index `guidIndexOf`, `moduleGuids`, `factoryVars`,
     `factoryAssignments`, `memberChain`, `walkValue`, `childEntries`, `readModule`, `moduleIssue`;
   - `designspec.mjs` (advisory reachability): `calledMembers`, `closingParen`, the string/comment scanners, the
     regex constants (`NOT_IN_WORD`, `IDENT`, `PLATFORM_REQUEST_PREFIX`), `esc`;
   - `nearcopy.mjs` imports `./engine.mjs`, so it moves only together with the AST slice;
   - `runtime-rules.mjs` (imported by `quality.mjs`, shared with it): imports `./engine.mjs` (`parseDefineModule`,
     `isFunction`, `lineOf`, `walkAstBounded`, `staticPropKey`), `./conventions.mjs` (`memberKey`) and `node:fs`,
     `node:path`, `node:url`; reads `registry/platform-surface.json` relative to its own path, so that file ships
     next to it in either location;
   - `memberKey` (`conventions.mjs`, a pure AST helper) is shared: it moves to `bundle.mjs` with the bundle readers;
   - `quality.mjs` also imports `clio-lint.mjs`, which imports `diagnostics.mjs` (it spawns `clio` through
     `node:child_process`): the shared closure takes only the two process helpers it needs (`processes.mjs`), and
     `toolkit/engines/_page-quality/tests/run.mjs` pins the closure's exact member list;
   - `walkModuleCalls` (`designspec.mjs`) stands on the source-text helpers `reEsc`, `codeOnly`, `calledIn` and their
     patterns, which `designspec.mjs` uses elsewhere: they move to `sourcetext.mjs` so that `modulewalk.mjs` does not
     import `designspec.mjs`.
3. **Consumer harness.** PR-A has no optimizer yet, so it adds a small consumer harness under
   `engine-tests/page-quality/` that imports every shared symbol through the path the optimizer will use; the
   import-smoke test runs it next to the migration entry points.

### 1.1–1.8 Steps

| Step | Work | Files |
|---|---|---|
| 1.1 | AST slice of `engine.mjs` → `ast.mjs`: `getAcornParse` + vendor gate state, `findDefineCall`, `findFactoryReturn`, `parseDefineModule`, `parseJsExpression`, `stringSlots`, `walkAstBounded` (+ `MAX_WALK_NODES`, `MAX_WALK_DEPTH`), `WALK_SKIP_KEYS`, `pushChildren`, `childNodesOf`, `staticPropKey`, `isFnNode`, `isFunction`, `lineOf`, `endLineOf`. `engine.mjs` re-exports them. **Even under B** the mapper golden that inspects `engine.mjs` for the gated parser load (`run-mapper.mjs`, the gated-load assertions) is retargeted to `ast.mjs`. | `engine.mjs`, `ast.mjs`, `run-mapper.mjs` |
| 1.2 | `nearcopy.mjs` and `runtime-rules.mjs` re-pointed to `ast.mjs`; `runtime-rules.mjs` takes `memberKey` from `bundle.mjs` (1.3) and keeps `registry/platform-surface.json` beside it. Under A, the generator `scripts/build-platform-surface.mjs` (`DEFAULT_OUT`) and its test `run-mapper-runtime-patterns.mjs` move to the new path with it. | `nearcopy.mjs`, `runtime-rules.mjs`, `registry/platform-surface.json`, `scripts/build-platform-surface.mjs`, `run-mapper-runtime-patterns.mjs` |
| 1.3 | `conventions.mjs` split: pure bundle readers (`GUID_RE`, `NAME_KINDS`, `DEFAULT_REQUEST_PREFIX`, `MODULE_SCHEMA_NAME`, `normalizePrefix`, `prefixesOf`, `bundleDeps`, `bundleArgs`, `moduleAliases`, `moduleShape`, `handlerEntriesByRequest`, `bundleCustomNames`, `foreignNames`, `memberKey`, GUID index over a plain `Map`) with their private helpers → `bundle.mjs`; manifest-bound functions stay; `conventions.mjs` re-exports the moved names for its importers (`mapper.mjs`, `assemble.mjs`, `csharp.mjs`, `designspec.mjs`, `tasks.mjs`, `migrate.mjs`, `codemap.mjs`, `quality.mjs`, `runtime-rules.mjs`) and for the engine tests that import it (`run-mapper.mjs`, `run-mapper-conventions.mjs`, `run-mapper-module-deps.mjs`, `run-mapper-plan-layout.mjs`, `run-tasks-stand-changes.mjs`). | `conventions.mjs`, `bundle.mjs` |
| 1.4 | `quality.mjs` keeps its positional API and takes a trailing options object `{ planCodes }` on `lintPageQuality(entry, options)`, `lintModuleQuality(name, src, options)` and `lintRunQuality(pages, modules, external, wholeRun, created, options)`; the run lint passes it to both the per-page loop and the module-lint loop. (The `thresholds`, `constantsGuids` and `listPage` parameters this row named are not in `quality.mjs`.) Default `planCodes: true` keeps migration output. Migration decisions stay in verify (`designspec.mjs` `codeQualityRows` / `resolveQualityVk`). A `lintPage(entry, options)` adapter also accepts **config-only** entries (today `lintPageQuality` returns `null` when no code section is present). | `quality.mjs` |
| 1.5 | `codemap.mjs` is **not shared**: the optimizer needs `quality.mjs`, `nearcopy.mjs`, the AST slice and the bundle readers, not the migration's `Page code` row. Sharing codemap would mean breaking both the direct `designspec.mjs` cycle and the indirect one through `reads.mjs`; out of scope. | — |
| 1.6 | `importClosure` (`codemap.mjs`) stays **private** with today's migration behaviour. The optimizer gets its own `dependencyGraph(entry, readBody)` in PR-B (2.2). `walkModuleCalls` (defined in `designspec.mjs`) moves to `modulewalk.mjs`, with the source-text helpers it shares with `designspec.mjs` in `sourcetext.mjs`, and `designspec.mjs` imports both; it is extracted only as an advisory reachability helper behind `{ modules, aliases }`; never used to read modules or to argue behaviour is preserved. | `codemap.mjs`, `designspec.mjs`, `modulewalk.mjs`, `sourcetext.mjs` |
| 1.7 | **Vendor and test consumers** — complete list, all updated in one commit when a path moves (location A), and checked for location B: `engine.mjs` (parser loader import and vendor path), `verify-vendor.mjs` and `verify-vendor-upstream.mjs` (default paths), engine `package.json` test scripts, `run-mapper.mjs` goldens, `run-infra.mjs` (`VENDOR`, the named exports it imports, the CLI it executes), `.github/workflows/pr.yml`, `scripts/audit-vendored-acorn.mjs`, `eslint.config.mjs`, root `package.json` (coverage exclusions), `.sonarcloud.properties` (comment + `sonar.exclusions`, including the `engine/registry/**` exclusion), and for `registry/platform-surface.json` its generator `scripts/build-platform-surface.mjs` (`DEFAULT_OUT`) and the generator test `run-mapper-runtime-patterns.mjs`. Under A: move `acorn.cjs`, `acorn-LICENSE.txt`, `provenance.json`, `verify-vendor*.mjs` together and keep CLI wrappers and named exports at the old paths. | vendor, CI, configs, tests |
| 1.8 | New runner `engine-tests/page-quality/run.mjs` added to the engine `package.json` `test` script, to every CI invocation list (cross-platform jobs included) **and** to `run-infra.mjs`'s required-runner list. Update the `run-mapper-quality.mjs` source-layout assertion (`quality.mjs imports only engine siblings`) explicitly, and add the same assertion for `runtime-rules.mjs`, allowing its `node:` built-ins and no other package. | engine-tests, CI |

Exit criteria: migration goldens and verify output byte-identical; `npm test`, `pytest tests/`, eslint, vendor
audit green; migration `SKILL.md` bytes unchanged; consumer harness and installed-artifact import check green.

## 2. PR-B — analysis CLI

Goal: `page-quality.mjs` analyses a Freedom page and its dependency graph. ~4–5 days.

| Step | Work |
|---|---|
| 2.0 | Freeze the contracts from §0 (input modes, finding identity, proposal identity) as a JSON schema + doc, reviewed before PR-B and PR-C proceed in parallel. Recipe ids come from a catalog stub; unknown rule → `report-only`. |
| 2.1 | Live input: the editable body + target identity + checksum saved by the skill, **plus the raw body of every parent layer** from `get-page-hierarchy`, each with its provenance (schema UId, package, hierarchy level). Parent bodies feed lint and `dependencyGraph` (2.2); every finding records the layer it comes from. A finding in a parent layer is never applied to that layer. When the developer's package already holds an editable layer of the page (the PR-D target, 4.2), the finding becomes a proposal for that layer; when it holds none, the finding becomes a proposal for a replacing schema (PR-F); otherwise it stays report-only. When the response sets `bodiesOmittedForSize`, the skill re-reads the chain one layer at a time (`--offset` / `--limit 1`); a layer whose body still exceeds the budget is listed as `unread` and the analysis is reported as **partial** — never a silent skip. Offline input: `bundle.json`, raw `body.js` (`SCHEMA_*` markers), folders — analysis only. **Non-executing normalization** of config sections: parse as a JS expression; literal-only trees (objects, arrays, single/double-quoted strings, numbers, booleans, null, template literals without expressions) become values with an offset map; anything else yields a `section partially analysed` diagnostic — never a silent skip, never `eval`. |
| 2.2 | `dependencyGraph(entry, readBody)`: nodes for every module imported by the editable body or a parent layer (each edge records the layer that declares it), edges classified as **static slot**, **dynamic slot** (kept, today `parseDefineModule` drops it from `deps`), **text-fallback** (from `bundleDeps`), **convention-only** candidate (`<Schema>Module`), **platform** (excluded); per node: `read` / `missing` / `unreadable`. The report lists every non-`read` node. |
| 2.3 | `--scope <dir>` adds sibling pages for cross-page rules. No implicit `wholeRun`: `unused-module-export` = "not referenced in the inspected scope"; promoted only when the developer declares the scope complete for that module (owner + all consumers), and even then report-only. |
| 2.4 | Developer severity profile (`high` / `medium` / `low` / `info`, no "blocking"), tuned only after decision 0.6: `plan-code-in-comment` off unless `--include-agent-codes`; `guid-literal-data-reference` in `viewConfig` lookup defaults → `info`; `page-without-module` → `medium` above a handler-size threshold; `handler-without-next` keeps the architecture rule (custom requests pass `next` too) at `medium`. |
| 2.5 | Output: `findings.json` (contract §0) + `findings.md`. Exit codes: 0 no findings ≥ medium, 2 findings, 1 unreadable input. |
| 2.6 | Tests: 5–8 raw bodies with handler code (`OAuthClientAppEditPage`, `SegmentResumeModalPage`, `SysDataSegment_FormPage`), a single-quoted / non-JSON config body, a config-only page, a body with a repeated snippet (occurrence ids), a dynamic-dependency module, a layer chain whose finding and module import exist only in a parent layer, a chain response with `bodiesOmittedForSize` (paged re-read, and a partial result for a layer that stays over the budget); MbContract bundles and module-lint sets; golden `findings.json`; corpus smoke (not in CI) over PackageStore asserting no crash and no silently skipped section; **differential fixtures vs clio `validate-page`** pinned to a clio version. |

## 3. PR-C — recipes and proposal engine

Goal: every finding maps to a proposal with an honest tier. ~4–5 days.

### Tiers

| Tier | Meaning | Applied in |
|---|---|---|
| **mechanical** | One page artifact, exact edit at known spans, behaviour-preserving under stated preconditions | PR-D |
| **guided** | One page artifact, agent-written change against a recipe that may change control flow, return value or error policy; the concrete diff is shown before approval; needs a targeted check | PR-E1 |
| **structural** | Several artifacts (module created/changed, dependencies, other pages) | PR-E2, after clio prerequisites 0.3 and 0.8 |
| **report-only** | No recipe, or not applicable in the current input mode | never |

### Recipe catalog (initial)

| Rule | Tier | Precondition / note |
|---|---|---|
| `plan-code-in-comment` (only with `--include-agent-codes`) | mechanical | Comment-only edit. |
| `guid-literal-data-reference` in **executable code** (handlers, converters, validators) | mechanical only if: the page binds the module through a static AMD slot (`dependencyGraph`); the alias resolves lexically at the use site (no parameter or local shadows it); the module **exports** a string constant equal to the literal **with the same casing**; the module snapshot is re-read and unchanged at apply time | Otherwise structural. Non-exported constants never qualify (the existing GUID index includes private values and lowercases them, so it is a lookup aid, not proof). Changing an existing shared export needs consumer coverage (2.3) first. |
| `guid-literal-data-reference` in **config sections** | report-only | clio reads config sections as JSON-like data; a member expression there can break read-back. |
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
| 3.4 | `proposals.md`: `P1..Pn` ranked by severity × reach; tier, artifacts, concrete diff (mechanical and guided) or brief (structural, and every proposal in offline mode). A brief is never approved or applied: a structural brief becomes an approvable before/after proposal only when its concrete diff is materialized against the exact live targets (6b.3), and the approval covers that diff hash; offline briefs stay briefs (AC2 scope note, §0), risk note, required checks, status (`proposed` / `approved` / `applied` / `skipped` / `failed` / `stale`). Next to it PR-C writes `proposals.json` with each proposal's persisted payload (§0); it is rewritten whenever a proposal is recomputed (3.3). |
| 3.5 | Per-recipe positive and negative behavioural fixtures, including `await next?.handle(request); await post(request);`, terminal `next` with `try`/`finally`, mutation / shared receiver / rejection order for loads. |

## 4. PR-D — the skill: analyse, propose, apply mechanical page edits

Goal: `skills/freedom-page-optimizer/` (working name). ~6–7 days.

### 4.1 Layout and run folder

`SKILL.md` (router), `agents/openai.yaml`, `references/{analyse,propose,apply,change-sets,layers-and-packages,runtime-checks,report}.md`.
Run folder `.freedom-page-optimizer/<Schema>/<timestamp>/`: `original/` (each artifact as read: editable body,
target identity, checksum, package), `findings.json`, `proposals.md`, `proposals.json` and `approvals.json` (the
persisted handoff for resume, §0), `changesets/`, `worklog.md`, `report.md`.
Never reuse `.clio-pages/` (`get-page` overwrites it).

### 4.2 Ownership and writable target — per artifact

For the page layers (`get-page-hierarchy`) and every module node of `dependencyGraph`: package, editable by the
developer or not, package dependencies, known consumers in the inspected scope. Modules are never written in PR-D.

PR-D writes a page only when **all** hold; otherwise its proposals stay analysis-only with the reason:
- the target is the **existing, unlocked editable layer** that `get-page` resolved, and its schema UId and package
  match the run-folder snapshot (`get-page` cannot read a chosen layer, and returns a generated empty body when the
  resolved package has none — so redirected writes and new replacing schemas are deferred to the guarded read/create
  of PR-F, §6c, after clio prerequisite 0.9);
- the developer declared the target **exclusive** for this run (a test app on the test stand) — required while clio
  has no atomic server-side conditional save (0.7); `require-checksum` narrows the window but is not atomic;
- every write passes `require-checksum` (clio ≥ 8.1.0.165): a missing checksum or a blank server checksum is refused
  (`checksum-missing` / `checksum-unavailable` → stop), and the write result reports its `conflictGuarantee`;
- the page has no baseline Error findings (4.3);
- a **runtime check is available** (form page with a baseline, AC3): the page is a form page that `page-smoke` can
  open (`#Card` route) and its runtime baseline was captured before the write (4.4, 4.6 step 0). List pages stay
  analysis-only until clio prerequisite 0.10 (ENG-109327) ships; a page whose baseline cannot be captured stays
  analysis-only regardless;
- the page has **no chart widgets** (`crt.ChartWidget`) in its `viewConfigDiff`. `update-page` runs clio's before-save
  preprocessing on the whole submitted body, in every mode, before validation and save
  (`PageBodyBeforeSavePreprocessingPipeline`, today only `ChartConfigKeyOrderPreprocessor`); when a chart config needs
  key reordering it re-serializes the whole `viewConfigDiff` section, so even a handler-only edit can change bytes
  outside its approved spans. A replace dry run returns neither the persisted body nor a signal that preprocessing
  changed it (only append dry runs return `appendProjection`; checked up to clio 8.1.0.172), so nothing proves before
  the write that the rest of the body survives, and a 4.6 step-5 mismatch would come only after the write. A chart page
  is therefore **analysis-only as a whole** — every proposal on it, wherever its spans lie — until clio offers an
  exact persisted-body preview for a replace; then a write is allowed only when that preview equals the expected
  stored body outside the approved spans.

### 4.3 Analyse

PR-B CLI in live mode over the editable body and the parent-layer bodies (2.1); `validate-page` on the UNCHANGED editable body records **baseline** Error findings. A page
with baseline Error findings is **analysis only in PR-D**: no mechanical recipe repairs clio's structural Errors,
and a repair group needs its own approval and recovery design (§11). UX lens through `creatio-ui-guidelines` (loaded by skill name) as a separate,
report-only section.

### 4.4 Runtime-check safety

- **The exercised path is declared first**: open in edit mode on the designated record → wait until ready (platform
  data-source loads included) → read buttons, fields, console → close / navigate away. No click or other UI action
  is performed on the page (`page-smoke` without click, AC3). Every request that path can
  fire is classified, not only the open: `crt.HandleViewModelInitRequest`, `crt.HandleViewModelResumeRequest`
  (attach), `crt.HandleViewModelAttributeChangeRequest` fired by loads, platform data-source loads, and the
  pause/destroy requests fired on navigation.
- **Freedom open-effect classifier** (new; the migration's `writesOnOpen` covers only Classic hooks `init`,
  `onEntityInitialized`, `onRender`): follows each classified request through the handler chain across layers and
  into modules; a reached save / insert / update / delete / process start is a **known write**; unresolved paths
  (unread module, dynamic call, platform-driven load with custom handlers) are **unknown**.
- Known or unknown effects anywhere on the path → the developer's explicit authorization before any open. Same
  policy for the baseline, candidate and Designer checks.
- Forms open only on the **test record the developer designated** (0.4); never a record picked automatically.
- The comparable **baseline is captured before the write** (4.6 step 0); without it the proposal is not written
  and stays analysis-only (4.2) — there is no `unverified` write.
- List pages (`page-smoke` opens only `#Card` routes at 8.1.0.161): analysis-only — a recorded decision (§0 scope
  decisions), not an omission — until clio prerequisite 0.10 (ENG-109327) adds a `#Section` list-page mode.
- `page-smoke` is a smoke signal; every guided or structural proposal lists its targeted manual check.

### 4.5 Propose and approve

`proposals.md` and `proposals.json` from PR-C (3.4). Each proposal is approved individually; the approval (proposal
id, diff hash, time) is recorded in `approvals.json`, which resume reads (§0). `worklog.md` keeps the human-readable
log of the same decisions and is never read on resume.

### 4.6 Apply — page writes only

Per approved proposal, `changesets/P<n>.json`: target identity (schema UId, package UId), the **pre-proposal**
editable body and checksum, the expected new body, write mode, and the checkpoint fields below. Preconditions: 4.2.

0. Runtime baseline per 4.4. If it cannot be captured, stop before any write: the proposal stays analysis-only
   (4.2) with the reason recorded.
1. Re-read the editable body; stop if body or checksum differ from the pre-proposal state.
2. Build the candidate offline; it must pass clio's default validation with **no Error finding**.
3. `update-page` in **replace** mode with `target-schema-uid`, the pre-proposal checksum and `require-checksum`; `dry-run` first, then
   the write. Never `append` for handler changes (append de-duplicates handlers by request).
4. **Checkpoint immediately after the write**, before any check: target, expected stored body, the returned
   checksum. Uncertain outcome (timeout, transport error) → re-read: body equals the expected body → `written`,
   and the checksum of that re-read becomes the checkpoint checksum (a timed-out write returns none); equals the
   pre-proposal body → `not written`; anything else → `unknown`, stop the run.
5. Read-back must equal the expected stored body (byte comparison) and carry the checkpoint checksum. Any byte
   difference or another checksum → failure (someone else's edit or re-serialization).
6. Re-lint (target finding gone, nothing new) and the runtime check per 4.4.
7. A step-5 failure (the read-back differs from the expected stored body or carries another checksum) → **no
   rollback**: the stored body is not the one this run wrote, so the 4.7 precondition cannot hold and a restore could
   overwrite someone else's edit. Stop the run in a recorded state (checkpoint, read-back body and checksum) and list
   the page in the report for manual cleanup. A step-6 failure (re-lint or runtime check; the read-back matched) →
   **rollback of this change set** (4.7). Success → mark the change set confirmed, re-analyse, mark stale proposals.

Stops and asks on conflict, `package-choice-required`, a checksum mismatch or a `checksum-missing` /
`checksum-unavailable` refusal. A new Error finding or a runtime regression found in step 6 first rolls the change
set back (4.7), then stops and asks; a step-5 failure stops without a rollback (step 7).

### 4.7 Rollback

Per change set, in reverse order: write the change set's **pre-proposal** body with the **checkpoint checksum** as
the pin, only if the current body still equals the checkpoint's expected stored body; otherwise stop (edited
since; the run stops in a recorded state and the report lists the page for manual cleanup, as in 4.6 step 7). It is
reached only from a 4.6 step-6 failure, after the read-back matched. Rollback runs the same checkpoint and read-back
steps as 4.6 (steps 3–5); a rollback whose own read-back differs stops the same way. Earlier confirmed change sets
are kept. Because PR-D refuses pages with baseline Error findings, every pre-proposal body it restores already
passed clio validation.

### 4.8 Report

Found / applied / skipped (reason) / stale / remaining; baseline vs final Error findings; runtime check result per
write; proposals left analysis-only for lack of a runtime check (list page, no baseline); manual checks left to the
developer.

### 4.9 Exit criteria of PR-D (before any stand write ships)

- Fake clio adapter tests: single-artifact write, checksum conflict, blank server checksum (`checksum-unavailable`) and missing
  checksum (`checksum-missing`), uncertain outcome in each of the three classes (a resolved `written` records the re-read checksum as the checkpoint checksum), read-back that differs from the expected stored body (any byte) → recorded
  stop with no rollback write, failed re-lint → rollback of the current change set with earlier ones kept, rollback after an intervening edit, refusal
  of a baseline-Error page and of a non-exclusive target, refusal of a list page and of a page whose runtime
  baseline could not be captured, a `package-choice-required` response (recorded stop, no write call), refusal of every proposal on a page with chart widgets, including a handler-only edit on a page whose chart config
  needs key reordering (no write call reaches the adapter).
- Unchanged-section assertions: an applied proposal changes only its spans.
- On the stand: all mechanical proposals on 3 benchmark pages without chart widgets; on one page with chart widgets,
  every proposal stays analysis-only with the reason recorded; Designer round-trip (open in the designer, save
  without changes, re-read: body unchanged); runtime checks per 4.4.

## 5. PR-D (cont.) — repository integration

| Step | Work |
|---|---|
| 5.1 | Frontmatter: `name` = folder, `description` ≤ 1024 bytes, strict YAML (`tests/test_frontmatter_yaml.py`). Routing: `creatio-ui-guidelines` triggers on any creation, editing or review of a Freedom page; the optimizer owns code analysis/refactoring of an existing page and loads the guidelines as an overlay. Load-bearing substrings in `LOAD_BEARING_DESCRIPTION_SUBSTRINGS` (`tests/test_release_structure.py`); representative routing prompts as a documented check. |
| 5.2 | Telemetry under the existing `app-maintenance` value: register the skill in `SKILL_WORKFLOWS` (`tests/test_product_telemetry_contract.py`); take stage names only from clio (`get-guidance name=product-telemetry`, `get-tool-contract`) — clio has no `rollback` stage, so a rollback is reported inside the apply stage's outcome; add the optimizer's checkpoint mapping (analyse-only completion, proposal, approval, apply) to `context/product-telemetry.md`. |
| 5.3 | README skills table, release notes, `agents/openai.yaml`; installed-artifact check for the skill. |
| 5.4 | pytest structure tests for the skill (references exist, links resolve, no ticket keys in shipped text). |

## 6. PR-E1 — guided page apply

Page-only; no clio prerequisite beyond those of PR-D. ~4–5 days.

| Step | Work |
|---|---|
| 6.1 | Guided proposals: agent-written diff on the page, materialized and reviewed before approval (the approval covers that diff hash); same preconditions (4.2) and write protocol (4.6–4.7) as PR-D. |
| 6.2 | Each guided recipe carries its targeted manual check (save path, error path) in the report; the proposal is `applied, check pending` until the developer confirms it. |
| 6.3 | Exit criteria: fake-adapter tests for a guided write and its failure path (re-lint failure, regression → rollback); one guided proposal per recipe family on the stand with its manual check. |

## 6b. PR-E2 — structural apply

Gated on clio prerequisites 0.3 and 0.8; until then structural proposals stay proposal-only. ~5–6 days.

| Step | Work |
|---|---|
| 6b.0 | **Affected pages and the runtime gate before the first write.** Before any artifact of a change set is written (the module comes first), the skill lists the change set's **affected pages**: the page the proposal comes from, every page the change set writes, and every consumer (2.2, 4.2) of each module it writes or extends. A written module's consumers come from the inspected scope (2.3); when the developer has not declared that scope complete for the module, its consumer list is not proved complete and the change set stays analysis-only. **Every affected page** must pass the 4.2 page preconditions (form page that `page-smoke` opens, no baseline Error findings, no chart widgets) and the 4.4 rules (designated test record, open-effect authorization), and gets its own runtime baseline captured before the first write (4.4, 4.6 step 0). One ineligible page — a list page, a chart page, a failed baseline — stops the change set before the module write: zero writes, the proposal stays analysis-only with the page named. |
| 6b.1 | Multi-artifact change sets: module extend with the guarded module write and module create with the guarded module create (both 0.3) in a package the developer names — the approval of the change set covers that package and the module name — `SCHEMA_DEPS` / `SCHEMA_ARGS` edits, package dependency checks, write order (module before the page that imports it), a checkpoint per artifact as in 4.6. **The other 4.2 preconditions apply to every artifact of the change set**, not only to the page: exclusivity — until clio ships the atomic conditional save (0.7), the developer declares the page and every module the change set writes or creates exclusive for this run, because creating a module does not make it exclusive; every write with `require-checksum` (`update-page` and `update-client-unit-schema`); a write target that is the existing editable layer matching the run-folder snapshot by schema UId and package, or for a create the package the developer named; no baseline Error findings on the page; and no write on behalf of a page with chart widgets (4.2). |
| 6b.2 | After the change set's last write: re-lint every written artifact (target finding gone, nothing new) and run the no-click runtime check on **every affected page** against its own 6b.0 baseline (4.4). A failure on any one of them, any partial failure and any uncertain outcome are compensated using only guarded operations (0.8): created schemas, dependency edges, resource registrations. When compensation cannot be proved safe, the run stops in a recorded state and the report lists what is left for manual cleanup. |
| 6b.3 | Structural verification: concrete diffs reviewed before approval; handler inventory per request — order, conditions and `next` paths — unchanged; advisory reachability (1.6) shows the same requests reached. |
| 6b.4 | Exit criteria: fake-adapter multi-artifact tests (partial write, conflict mid-change-set, module create refused when a module with that name exists in another package or layer, compensation, rollback after an intervening edit, failed re-lint or runtime check after the module write → compensation, refusal of a list page and of a page whose baseline could not be captured with zero write calls reaching the adapter, a two-page change set whose second affected page is ineligible (list page, chart page or no baseline) with zero write calls reaching the adapter, a module whose consumer list is not declared complete with zero write calls, a change set whose runtime check passes on the source page but regresses on a second affected page → compensation) and 2 structural proposals on the stand with their manual checks. |

## 6c. PR-F — writes into a replacing schema

Gated on clio prerequisite 0.9 (and 0.8 for compensation); until then changes to read-only layers (OOTB or a
foreign package) stay proposals. ~4–6 days.

| Step | Work |
|---|---|
| 6c.1 | Target choice: the developer names the package; the skill checks it is editable, depends on the parent layer's package, and is not the parent's own package. The named package must hold no layer of the page (`get-page-hierarchy`); when it does, the parent-layer finding goes to that layer through PR-D (2.1, 4.6–4.7) and no create is proposed. |
| 6c.2 | **The creation is a proposal of its own**: the developer approves the guarded create for the named package and the parent layer's identity and checksum, separately from any page edit. **Page gate first:** before the create, the page as resolved now passes every 4.2 page precondition listed in 6b.0 (a form page that `page-smoke` opens, no baseline Error findings, no chart widgets) and the 4.4 rules, and its runtime baseline is captured (4.4, 4.6 step 0); a list page, a chart page, a page with a baseline Error finding or a failed baseline stops before the create and the page stays analysis-only, with zero create calls. **Exclusivity first:** as part of the create approval, the developer declares the layer to be created exclusive for this run, from before the create through its compensation. clio offers neither a reservation nor an atomic conditional delete (the 0.8 guarded delete compares the checksum and deletes in a separate request), so this declared reservation is what keeps an edit out of the window between the checksum check and the delete, as for writes until 0.7; without it there is no create. Create the replacing schema through the guarded create (0.9), pinned to that identity and checksum from the run-folder snapshot; read the new layer back by schema UId and record it in `original/` as the write target. Then re-lint the page and run the no-click runtime check against the baseline; a failure is compensated with the guarded delete (0.8), issued only while that declaration covers the layer; otherwise the run stops in a recorded state and the report lists the layer for manual cleanup. |
| 6c.3 | **Approval is rebound to the new layer.** An approval given before the create covers the old target and lapses with it: each proposal is materialized again against the body read back in 6c.2, gets a new target identity, `sourceHash` and diff hash, and is approved again (§0); a resumed run applies it only when those hashes match the new layer. **The parent stays pinned:** each re-materialized proposal and its approval carry the parent layer's identity and checksum from the run-folder snapshot (§0 parent pin), and the parent is re-read and compared before the dry-run and again right before the save; a changed parent stops the write and lapses the approval, because the finding and the proposed customization were computed against the old parent. That check is client-side, so until a server-side guard covers the parent, the developer declares the parent layer unchanged for the run as part of the exclusivity declaration below. Then apply it with the PR-D / PR-E1 write protocol (4.6–4.7) under the 4.2 preconditions, with one replaced: instead of "the existing editable layer that `get-page` resolved", the target is the layer created in 6c.2, and its schema UId and package must match the 6c.2 read-back by schema UId recorded in `original/` (0.9). The other 4.2 preconditions carry over unchanged: exclusivity — until clio ships the atomic conditional save (0.7), the new layer is a target the developer declared exclusive for this run; the declaration made before the create (6c.2) covers it, because creating the layer does not make it exclusive; every write with `require-checksum`; no baseline Error findings; the runtime check, satisfied by the 6c.2 gate and baseline; and no write to a page with chart widgets (4.2). The guarded delete (0.8) compensates only the create: a failed create, and a re-lint or runtime failure right after it (6c.2); it pins the schema UId, package and checksum of the 6c.2 read-back and runs only under the 6c.2 exclusivity declaration. The first page write into the new layer follows 4.6 step 7 and 4.7 unchanged: a step-5 read-back mismatch stops the run in a recorded state, and a step-6 failure rolls the change set back to the 6c.2 body. Either way the created layer stays in place and the report lists it. |
| 6c.4 | Exit criteria: fake-adapter tests (create conflict, parent changed between read and create, failed first write → 4.6 step 7 handling with no delete call (a recorded stop on a read-back mismatch, a rollback to the 6c.2 body on a re-lint or runtime failure), an approval given before the create lapsing and being asked again on the new layer, a resume across the create, a concurrent edit of the new layer before the first save refused by the checksum check, a target not declared exclusive refused before 0.7, a parent edit after the create stopping the write before dry-run and before save, refusal of a list page, a chart page, a page with a baseline Error finding and a page whose baseline could not be captured before the create (zero write calls reaching the adapter), a named package that already holds a layer of the page (no create proposed, the finding routed to that layer through PR-D, and a create the guard refuses with zero create calls), a failed re-lint or runtime check after the create → guarded delete, a create approval without the exclusivity declaration refused with zero create and delete calls, a failed post-create verification whose layer the declaration does not cover (a resumed run without it) → recorded stop with no delete call) and one replacing-schema proposal on the stand with its manual check. |

## 7. Docs and release

Release notes for PR-A and the skill; `docs/` decision record for the shared engine location (1.0).

## 8. Validation (after PR-D and PR-E1; PR-E2 cases when it ships)

| Check | How | Pass |
|---|---|---|
| Precision | CLI on the benchmark set; triage 50 `high`/`medium` findings by hand | ≥ 80% judged worth fixing |
| Corpus robustness | Corpus smoke over PackageStore | 0 crashes, 0 silently skipped sections |
| Parity with clio | Differential fixtures on the pinned clio version | Same findings for shared rules, or each difference documented |
| Recipe correctness | Per-recipe fixtures (3.5) | All green; negative cases make no edit |
| Apply safety | PR-D, PR-E1 (and PR-E2) exit criteria re-run on the full benchmark | Every write re-lints clean; rollbacks restore byte-identical bodies |
| Migration unaffected | Migration goldens + one migration dry run | Identical output |

Benchmark set: pages built by the migration on MbMigrationBench (#293), the MbContract recorded bundles, 3–5
PackageStore pages with handler code, one hand-written page on the test stand that exercises each recipe's
precondition and negative case.

## 9. Order and effort

1. Decisions 0.6 and 1.0; PR-A shared engine — 4–5 d
2. Contracts (§0, 2.0); then PR-B (4–5 d) and PR-C (4–5 d) in parallel
3. PR-D skill + mechanical page apply on exclusive targets + its safety tests + repository integration — 6–7 d
4. PR-E1 guided page apply — 4–5 d
5. Validation (§8) for PR-D/E1 and report on ENG-108326 — 3–4 d
6. clio prerequisites, separate clio PRs, can run in parallel from step 2: 0.7 atomic conditional save (no ticket
   yet, not estimated; ENG-108457 shipped the non-atomic `require-checksum`), 0.3 guarded module create (2–3 d; the
   guarded write shipped in ENG-108458), 0.10 `page-smoke` list-page mode (ENG-109327); 0.8 shipped (ENG-108459)
7. PR-E2 structural apply after 0.3 and 0.8 — 5–6 d; its validation cases — 1–2 d
8. clio prerequisite 0.9 replacing-schema create and layer read (ENG-109662, 2–3 d) on top of the shipped 0.8, then PR-F writes into a replacing schema
   — 4–6 d; its validation cases — 1 d

Rough total: toolkit up to E1 with validation ~25–31 developer days (items 1–5); remaining clio prerequisites: 0.3 create 2–3, 0.9 2–3, 0.7 and 0.10 not estimated;
PR-E2 6–8; PR-F 5–7. Non-exclusive targets need 0.7 (atomic save); structural apply needs 0.3 + 0.8; replacing schemas need 0.9 + 0.8;
list pages need 0.10.

## 10. Risks

| Risk | Mitigation |
|---|---|
| A "mechanical" edit changes behaviour | Mechanical set limited to comment cleanup and proven constant substitution; everything that can change a return value, control flow or error policy is guided with a reviewed diff. |
| Partial or uncertain writes | Checkpoint right after the write, byte-exact read-back, outcome classification, per-change-set rollback with the checkpoint pin (4.6–4.7); multi-artifact only in PR-E2 with guarded compensation. |
| Concurrent edits slip past clio's non-atomic checksum check | Exclusive test targets only, every write with `require-checksum` (refuses missing and blank checksums, re-checks before the save, not atomic), until clio ships an atomic conditional save (0.7). |
| Save pipeline re-serializes sections | Byte-exact read-back; pages with chart widgets analysis-only as a whole until clio previews the persisted body of a replace. |
| Module writes or schema deletes without guards | No module writes or creates until 0.3's guarded create ships; compensation uses only 0.8's guarded delete and resource removal. |
| Opening a page consumes data | Freedom open-effect classifier, unknown = authorization, designated test record (4.4). |
| Rules drift between toolkit and clio | Decision 0.6 first, differential fixtures pinned to a clio version. |
| Noise erodes trust | Developer profile, "inspected scope" wording, precision gate. |
| Moving engine code breaks the migration skill | Location B by default, re-exports, complete consumer list (1.7), byte-identical outputs, consumer harness. |

## 11. Open decisions

- Repair groups for pages already blocked by clio: combined approval hash, one checkpointed write, a tested recovery
  path (clio `validate=false` skips some content Errors but keeps structural checks) — designed after PR-D, or such
  pages stay analysis-only.
- Page-local rule ownership: toolkit vs clio (0.6).
- Shared code location A vs B (1.0) — recommendation B.
- Skill name (working: `freedom-page-optimizer`).
- `handler-without-next` on custom requests handled by one page: keep the architecture rule (default) or relax it
  for the developer profile.
- Whether UX findings from `creatio-ui-guidelines` stay report-only in this skill.
