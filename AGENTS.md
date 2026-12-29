# AGENTS.md — Creatio AI App Development Toolkit

This file is for agents and people who work on this repository. It holds no app workflow: the Creatio app
workflow (the orchestration contract, the Business Plan format, the gates and the stage playbooks) lives
in the `creatio-app-orchestrator` skill of the app-dev plugin (`toolkit/skills/creatio-app-orchestrator/` in this
repository, `skills/creatio-app-orchestrator/` in an installed plugin) and its `references/` folder. Platform rules live in clio-knowledge and reach the agent through `get-guidance`.
In this repository, the architecture rules for skills are checked by `tests/test_architecture_rules.py`.

## clio Coupling

CAADT does not pin a specific clio version. Users are expected to have the latest clio on PATH (`dotnet tool install clio -g` or `dotnet tool update clio -g`). `installer/install.py::preflight_clio()` only verifies that `clio` is on PATH; it does not check the version.

The actual coupling point between CAADT and clio is **MCP tool contracts**, which are resolved at runtime via `get-tool-contract`. If a tool CAADT depends on is missing or has changed signature, CAADT fails fast at session start with an actionable error (`Tool X not found in clio MCP — update clio or report CAADT bug`). No version pin needed.

## Versioning Policy (semver)

CAADT ships as a single versioned product (one number for plugin metadata, skills, rules, runtime scripts, docs, installer, MCP config). Canonical tag: `X.Y.Z` (without `v` prefix; e.g. `0.2.0`, not `v0.2.0`). Pre-release tags (`-rc`, `-beta`) are not used in v1.

**MAJOR (X.0.0)** — incompatible changes that require user action:
- Breaking change in workflow contracts (Business Plan format, gate flow).
- Breaking change in installed skill contract.
- Installer CLI breaking change (renamed/removed flags, changed install paths).
- Removal of a supported agent target (Codex / Claude / Cursor / Copilot).
- Removal of a runbook or required gate.

**MINOR (0.X.0)** — backward-compatible capabilities:
- New runbook or new optional gate.
- New supported agent.
- New clio MCP capability adopted (CAADT starts calling a tool that wasn't used before).
- New workflow capability without breaking existing contracts.

**PATCH (0.0.X)** — compatible fixes:
- Instruction text fix.
- Runtime script bugfix without behavior change.
- Installer fix that does not change CLI.
- Documentation update.

**Support policy:** Latest stable only. Patches are not backported to older minor branches.

## Release Flow

Releases are cut manually via the `Release` GitHub Actions workflow (`workflow_dispatch`) after a release preparation PR has already bumped versions and added the matching `RELEASE-NOTES.md` section. Maintainer enters the target version `X.Y.Z`; the workflow runs the Release Gate (5 gates: version format, release-notes section present, manifests already synced, tests pass, and canonical manifest match and tag availability), then tags and creates a GitHub Release with body extracted from `RELEASE-NOTES.md`.

Notes for each release live in `RELEASE-NOTES.md` (canonical file at the repo root). Add a `## X.Y.Z (YYYY-MM-DD)` section at the top of the file in a separate PR before triggering the release workflow. Subsections (`###`) are free-form per release (Features, Bug Fixes, Migration Notes, etc.).

<!-- BEGIN MANAGED SECTION: company-agent-policy v1.2.0 -->
<!-- Maintained by Toolkit maintainers; update both policy blocks together and run tests/test_attribution_policy.py. -->

## AI Change Attribution
The public Toolkit does not bundle an AI change-attribution integration or require an attribution skill. Attribution depends on the coding host and any separately installed company tooling.

The agent must:
1. Follow applicable repository-specific attribution instructions when their tooling is available.
2. If the host has an installed attribution integration, let it record edits according to its own documented contract. Claude Code hooks apply only to Claude Code sessions with those hooks installed; do not assume they run in Codex, Cursor, or GitHub Copilot sessions.
3. If no attribution integration is installed, continue the normal Git workflow. If a separate repository rule requires unavailable attribution tooling, report that specific gap and follow the repository's fallback or ask its maintainer; the Toolkit itself adds no attribution prerequisite.
4. Do not invent file markers, install attribution hooks, run manual attribution commands, or add `AI agents: ...` commit trailers solely because of this Toolkit policy. A separately installed integration owns whether it emits metadata or trailers; the Toolkit makes no guarantee that it does.

<!-- END MANAGED SECTION -->
