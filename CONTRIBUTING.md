# Contributing

Thank you for your interest in the Creatio AI App Development Toolkit. This document describes how to report issues, ask for help, and propose changes.

## Getting Help and Support

For general questions, installation problems, and feature requests, email **support@creatio.com**.

For non-sensitive questions you can also open a [GitHub issue](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/issues). Include the toolkit version, the host coding agent (Codex, Claude Code, Cursor, GitHub Copilot CLI), your operating system, and the steps that produced the problem.

For security issues, follow the dedicated channel in [SECURITY.md](SECURITY.md). Do not file security reports as public issues.

## Reporting Bugs

Before filing a new issue, please:

1. Confirm you are running the latest released version (see [GitHub Releases](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/releases)).
2. Search existing issues to avoid duplicates.
3. Include a minimal reproduction: the natural-language request you gave the agent, the resulting Business Plan or error, and the clio MCP commands involved if any.

## Proposing Changes

Pull requests are welcome. Before opening one:

1. Open an issue describing the change so it can be discussed before implementation.
2. Keep changes focused — one logical change per pull request.
3. Update or add tests under `tests/` for any behavior change. Run the existing test suite locally before pushing.
4. Update relevant documentation (`README.md`, `docs/`, `AGENTS.md`, `toolkit/skills/`, `context/`) when your change affects them.
5. Follow the repository's existing style and the contract in `toolkit/skills/creatio-app-orchestrator/references/orchestration-contract.md` for app workflow changes.
6. For a change to `portable/wrappers/creatio-ui-guidelines`, follow `docs/ui-guidelines-structure.md` (one home per rule, a checklist item for a new pass/fail rule) and measure the change with the `ui-*` cases described in `evals/README.md`.

By submitting a pull request you agree that your contribution is licensed under the same MIT License as the rest of the repository (see [LICENSE](LICENSE)).

## Security Review

This repository is public and its content runs on developers' machines: skills and rules steer what a coding agent reads, runs and sends, hooks and the installer execute code, and the workflows build and publish the release. A pull request that touches one of the paths below therefore needs a security review before merge, on top of the normal review.

**Security-sensitive paths:** the entries in the security section of [`.github/CODEOWNERS`](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/blob/main/.github/CODEOWNERS), which is the single list of these paths and of their security reviewers. GitHub requests their review on a pull request that touches one of them. This process requires their approval in every case; GitHub blocks the merge on it only while the branch ruleset has code-owner review turned on.

How it works:

1. Fill in the security checklist in the pull request template. Tick an item only when you checked it; write `n/a` and a reason when it does not apply.
2. A security reviewer who is not the pull request author approves the change. If the author is one of the listed security reviewers, another one approves. If no other reviewer is available, a maintainer adds another person to the security section of `.github/CODEOWNERS` in a pull request that one of the listed owners approves, rather than bypassing the review.
3. A new push after the approval needs a new approval.
4. Dependency updates in `package.json` and `package-lock.json` go to the default owners, not the security reviewers. Updates to GitHub Actions touch `.github/workflows/` and need the security review.

Security checklist (the same list is in the pull request template):

- **Secrets:** no tokens, keys, passwords, certificates or connection strings, including in examples, fixtures, tests and docs. Placeholders only.
- **Internal data:** no internal hostnames, URLs, tenant or customer names, ticket links, people's names or e-mail addresses, and no text copied from internal wikis or chats. `tests/test_internal_data.py` refuses known internal address shapes; test fixtures use hand-written `Demo` names, never code from an internal or customer site.
- **Command execution:** every command a skill, hook or script runs is listed in the pull request description. Arguments from user input or from files are quoted or validated, and nothing is built by concatenating untrusted text into a shell command.
- **Network calls:** every new host, URL, MCP server or download is listed and justified. Downloads are pinned to a version and verified by checksum, and nothing is fetched and executed in one step.
- **Prompt-injection exposure:** text read from pages, files, tickets, logs or tool output is treated as data. No skill instruction lets that text choose a command, a path, a recipient or a permission, and destructive or outward-facing steps keep an explicit user confirmation.

## Attribution Policy Maintenance

Toolkit maintainers own the `company-agent-policy` sections in `AGENTS.md` and `CLAUDE.md`.
Update both sections together and advance the policy version when the contract changes. External
policy synchronization must go through a pull request and the same CI checks as other changes.
The public Toolkit must not require internal attribution tooling that its release does not ship.
Host-specific attribution integrations remain responsible for their own metadata and trailer behavior.

Run `python -m pytest tests/test_attribution_policy.py` before publishing a policy update. The tests
check matching policy blocks, conditional host integration, and shipped instruction files, manifests
and hook scripts for `$skill-name` references that the release does not ship. The existing PR test workflow discovers this file
automatically. Verify the same rules against the assembled release before publishing it.

## Source layout

Edit portable skill wrappers in `portable/wrappers/` and portable procedures in `portable/procedures/`.
Edit toolkit-specific skills in `toolkit/skills/`, the Classic→Freedom engine and plan validator
in `toolkit/engines/`, and the workflow core in `toolkit/drivers/workflow-core/`. Hook sources
live in `toolkit/hooks/`, and RCA host configs, server code, and documentation live in
[`toolkit/mcp/rca/`](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/blob/main/toolkit/mcp/rca/docs/README.md). The plugins by domain (app development, migration, RCA) are
listed in the `plugins` map of `.release-manifest.json`, and each keeps its own host manifests in `plugins/<domain>/`.

The release manifest maps these sources to the paths hosts load. See
[Release Structure](docs/release-structure.md) for how to assemble the plugin locally.

## Dependencies

Code the release ships (the skills, engines, drivers, hooks and MCP servers under `portable/` and `toolkit/`,
`runtime/`, plus `installer/` from `release_extras` in `.release-manifest.json`) imports only the standard library and
files shipped next to it: it runs on the developer's machine with no install step. The other shipped entries,
`.github/plugin` included, carry data only. CI, test and maintenance code (`.github/workflows/`, `scripts/`,
`toolkit/engines/*/tests/`, `tests/`) may take npm dev dependencies.
The reasoning, the vendored-parser exception and the exact boundary are in
[`docs/engine-zero-dependency-decision.md`](docs/engine-zero-dependency-decision.md).

## Comments Describe the Code, Not Its Review History

A comment, a test's check title and a shipped reference doc state the rule or invariant that holds
right now. Who found a defect, in which ticket, pull request or review round, how severe it was
called and how the code behaved before the fix belong to the issue tracker and the pull request
thread, which keep that history already and keep it searchable.

So, in any comment, check title or doc under `portable/`, `toolkit/` or `context/`:

- No ticket key (`ENG-12345`), pull request number, review round, severity label or person's handle.
- No `before the fix`, `previously`, `used to`, `no longer` or `regression` narrative.
- Write the rule the code enforces and why it must hold. If a block says only what changed and
  nothing about what must be true, delete it.

Rewrite, do not strip: a block that carries both a rule and its history keeps the rule.

`tests/test_comment_hygiene.py` enforces this on every pull request. It exempts the records whose
subject *is* the history — `RELEASE-NOTES.md`, the decision records under `docs/` and `.ai/specs/`.
If you add such a record, add its path to that test's `EXEMPT_PATHS`.


## Cutting a Release

Maintainers cut a release with one release preparation PR: the `RELEASE-NOTES.md` section, a banner under
`docs/assets/` and the manifest bump from `node scripts/bump-version.js X.Y.Z`. Merging it runs the `Release`
workflow. The step-by-step procedure is the repository skill
[`.claude/skills/toolkit-release/SKILL.md`](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/blob/main/.claude/skills/toolkit-release/SKILL.md): Claude Code loads it in
this repository on "cut a release", and any other agent or person can follow the same file.

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating you agree to uphold it. Report unacceptable behavior to **support@creatio.com**.
