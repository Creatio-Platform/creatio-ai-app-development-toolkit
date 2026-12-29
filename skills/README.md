# Skills Directory

This directory hosts the CAADT skills: the app-workflow orchestrator entrypoint, an independent theming entrypoint, plus the reusable domain-expertise skills the app orchestrator hands off to.

## Active skills

- **`creatio-app-orchestrator/`** — single entrypoint skill that routes the host coding agent into the CAADT workflow: decision point `confirm-understanding` → Business Plan (Agent 2) → decision point `approve-business-plan` → environment setup (Agent 1) → implementation via clio MCP. Its orchestration contract and stage instructions live in its own `references/` folder; platform rules come from clio articles.
- **`creatio-branding-orchestrator/`** — independent entrypoint skill for branding and theming requests: collects brand colors, fonts, logos, and a theme name, runs the guided palette conversation through clio's theming guidance (`docs://mcp/guides/theming`) and color tool, then builds and applies the theme, the logos, a matching browser-tab favicon, and a background — the assets through clio's branding guidance (`docs://mcp/guides/branding`). A peer of the app orchestrator, not a stage of the app workflow — branding has no `confirm-understanding` / `approve-business-plan` decision points and produces no Business Plan.
- **`freedom-page-optimizer/`** — independent entrypoint skill for the quality of existing Freedom UI pages: analyses one page or a package of pages, proposes fixes as diffs, and writes the diffs the developer approves through clio MCP. Its engine is `toolkit/engines/page-optimizer/`, which imports the lint shared with the Classic→Freedom migration from `toolkit/engines/_page-quality/`.
- The app orchestrator hands off mid-workflow to reusable domain-expertise skills that live in this directory (e.g. data-model naming, Freedom UI guidelines). See each `*/SKILL.md` for the current set — it is intentionally not duplicated here.

## Design notes

- The **stage references** under `creatio-app-orchestrator/references/` (environment setup, requirements gathering, implementation) are stage playbooks loaded by the orchestrator at the right phase. They are not independently triggerable and must not be promoted to standalone user-facing skills, as they would risk being invoked before the decision points that precede their stage are decided.
- **Reusable domain-expertise skills** invoked mid-workflow by the orchestrator are permitted: they carry naming/UI knowledge the orchestrator hands off to, not a stage of the sequential decision-point flow. The app orchestrator remains the single entrypoint **for the app workflow**.
- A **separate standalone entrypoint** is warranted only for an independent workflow with its own trigger and no place in the app workflow's decision sequence — `creatio-branding-orchestrator` and `freedom-page-optimizer` are two (neither has a Business Plan or its decision points). Sequential workflow stages are not.
- The implementation stage uses clio MCP tools after approval at `approve-business-plan`, guided by the approved Business Plan and Technical Implementation Handoff produced through this skill.
