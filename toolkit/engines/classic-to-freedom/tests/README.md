# Classic→Freedom engine goldens

The goldens exercise the deterministic merge engine and mapper in the sibling `../engine/`
directory. The release ships the runtime engine and keeps the harness and fixtures in the checkout.

- `run.mjs` — merge-engine goldens (`mergeLayers`): layer order (F1), base-template seed (F2), tombstones, provenance.
- `run-mapper.mjs` — mapper + design-spec/plan goldens (`mapToFreedom` / `renderDesignSpec` / `renderPlan` / `migrate.mjs`).
- `_testkit.mjs` — tiny layer/op builders shared by both runners.
- `fixtures/` — synthetic Classic-schema layer bodies used as deterministic inputs.

## Run

From the repository root:

```
npm run test:engine
```

The root `package.json` declares the check sequence. The **Classic→Freedom engine goldens** CI
job uses separate steps to report each result, and `run-infra.mjs` checks that both sequences match.

Individual runners (from this directory) while iterating on one area:

```
node run.mjs            # merge-engine goldens
node run-mapper.mjs     # mapper / design-spec / plan / migrate.mjs goldens
node run-infra.mjs      # infra parsers + the shipped pure-decision block
```

## Lint and coverage

Both use contributor-only tooling declared in the repo-root `package.json` (ESLint, c8). The release excludes these packages,
and the engine has zero npm dependencies. Install the tooling once from the repo root:

```
npm ci --ignore-scripts
```

**Lint.** From the repo root, `npm run lint`. The config is `eslint.config.mjs`: the
recommended rule set for the engines, workflow core, telemetry hooks, plan validator, and repository
scripts. The vendored parser, generated files, and golden harness are outside the lint scope. The CI job **ESLint (skills, hooks, scripts)** runs the same command and fails on any finding.

**Coverage.** Node writes raw V8 coverage for every process started while `NODE_V8_COVERAGE` points at a
directory, so the gate is measured without changing how any runner is invoked. From the repo root, in bash:

```
rm -rf coverage
export NODE_V8_COVERAGE="$PWD/coverage/tmp"
npm run test:engine
unset NODE_V8_COVERAGE
npm run coverage:report
```

`coverage:report` prints the per-file table (statements, branches, functions, lines; `All files` is the overall
total) and writes `coverage/lcov.info`, `coverage/index.html` and `coverage/coverage-summary.json`. It covers
the Classic→Freedom, shared page-quality and page-optimizer engines and the workflow core, including modules the runners never load, which show 0%. No threshold is enforced. In CI the ubuntu leg of **Classic→Freedom engine goldens** collects coverage
across all of its steps, publishes the table in the job summary and uploads the report as the `engine-coverage`
artifact; the windows leg runs without coverage, and a failing report step never fails the job.

**Baseline** (CI ubuntu leg,
[run 36530688521](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/actions/runs/36530688521)):

| Scope | Statements / lines | Branches | Functions |
|---|---|---|---|
| All files | 98.61% | 88.16% | 98.87% |
| `toolkit/engines/classic-to-freedom/engine` | 98.58% | 88.53% | 98.85% |
| `toolkit/drivers/workflow-core` | 98.54% | 80.14% | 100% |
| `toolkit/drivers/workflow-core/adapters` | 100% | 80.64% | 100% |
| `toolkit/drivers/workflow-core/behaviour-analysis` | 98.97% | 84.50% | 98.11% |

Per engine module (lines / branches): `tasks.mjs` 99.40 / 87.37, `assemble.mjs` 100 / 95.21, `report.mjs`
99.28 / 82.83, `split.mjs` 100 / 90.47, `designspec.mjs` 98.56 / 90.26, `engine.mjs` 98.72 / 87.51, `mapper.mjs`
99.80 / 89.10, `migrate.mjs` 97.60 / 87.92, `reads.mjs` 90.36 / 78.87, `verify-vendor-upstream.mjs` 61.68 / 76.00
(its network path runs only in the separate upstream-authenticity job). V8 line coverage over-counts slightly, so
branches are the stricter number.
