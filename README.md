# Creatio AI App Development Toolkit

AI-driven toolkit for turning natural-language Creatio app requests into BA-style Business Plans, Technical Implementation Handoffs, and implementation-ready guidance for clio MCP execution.

The toolkit is installed as a local plugin or skill surface for coding agents. It keeps the workflow business-first: clarify the app request, produce the Business Plan, wait for approval, then implement through clio MCP using the approved plan.

Installer-supported agents: Codex CLI/Desktop, Claude Code, Cursor, and GitHub Copilot CLI.
The Classic→Freedom migration build (step 7 of `classic-to-freedom-migration`) dispatches one sub-agent per task, so it runs on Claude Code, Codex and GitHub Copilot CLI; a session that forbids sub-agents is asked once whether to build inline instead.
Other MCP-capable agents can use the repository manually if they can read the same instructions and connect to clio MCP.

## Quick Start

Prerequisites:

- An AI coding agent supported by the installer, or another MCP-capable coding agent for manual use.
- [clio](https://github.com/Advance-Technologies-Foundation/clio) installed and available in `PATH`. A Classic → Freedom migration needs clio 8.1.0.167 or later (`dotnet tool update clio -g`): its `--verify` runs `clio lint-page` on the built pages. A run that creates C# source-code schemas needs a clio release newer than 8.1.0.167, the first with `lint-page --schema`.
- Access to a running Creatio instance for implementation after Business Plan approval.

There are three ways to install — pick one.

### Install with the wizard (recommended for end users)

Install through the Creatio installation wizard, which downloads the latest release asset, runs `install.py`, and cleans up. See the [Set up the Creatio AI app development toolkit guide](https://academy.creatio.com/docs/8.x/no-code-customization/ai-development/creatio-ai-toolkit-setup) for the full wizard walkthrough, and [docs/install.md](docs/install.md) for setup-wizard behavior details.

### Register the remote marketplace (tech users)

If you already have Claude Code, Codex CLI, or GitHub Copilot CLI on `PATH`, register the marketplace and install the plugin directly — run the pair for your agent:

**Claude Code**

```bash
claude plugin marketplace add https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git
claude plugin install creatio-ai-app-development-toolkit@creatio
```

**Codex CLI**

Codex CLI has no non-interactive plugin-install command (`codex plugin` offers only `marketplace`), so
use the installer — it registers the marketplace, materializes the plugin into Codex's plugin cache,
enables it in `~/.codex/config.toml` and adds the `clio` MCP server:

```bash
python installer/install.py --target codex
```

Supported Codex CLI: 0.130 or newer (verified on 0.130.0 and 0.153.4). Older releases that still
offered `codex plugin add` are not supported by this installer path.

Or register the marketplace and install interactively: `codex plugin marketplace add <repository URL>`,
then `/plugins` inside Codex and pick `creatio-ai-app-development-toolkit`; run the installer once anyway
to add the `clio` MCP server.

**GitHub Copilot CLI**

```bash
copilot plugin marketplace add https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit.git
copilot plugin install creatio-ai-app-development-toolkit@creatio
```

**Install one domain only**

The same marketplace also lists the Toolkit split by domain: `creatio-toolkit-app-dev` (app development),
`creatio-toolkit-migration` (Classic UI to Freedom UI migration) and `creatio-toolkit-rca` (read-only root cause
analysis). Install one of them instead of the full plugin, for example
`claude plugin install creatio-toolkit-rca@creatio` or `copilot plugin install creatio-toolkit-rca@creatio`; in Codex
pick it in `/plugins`. The installer and the wizard install the full plugin: on Claude they first remove the marketplace
with the plugins installed from it, and on Codex they clear its cache, so a single-domain install has to be repeated
after them. See
[Plugins by domain](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/blob/main/docs/release-structure.md#plugins-by-domain).

See [docs/install.md](docs/install.md) for release-zip installation and agent-specific install details.

### Install from a local checkout (developers)

```bash
python installer/install.py
```

To install for only one agent, use `--target` with one of `codex`, `claude`, `cursor`, or `copilot`.

## Updates

CAADT updates each agent through that agent's native plugin update command when one is available. There are two ways to update — pick one.

### Update via native plugin commands

If you registered the remote marketplace directly (Claude Code, Codex CLI, or GitHub Copilot CLI), update the same way — refresh the marketplace catalog, then update the plugin. The refresh is required: a bare update resolves against the cached catalog and no-ops if it looks current. Run the pair for your agent:

**Claude Code**

```bash
claude plugin marketplace update creatio
claude plugin update creatio-ai-app-development-toolkit@creatio
```

**Codex CLI**

Codex has no native plugin update command — update it with the manual updater below (`--target codex`
limits the run to Codex). It re-registers the marketplace and re-materializes the full plugin from the latest
release. After it, repeat a single-domain install: this update does not keep one.

**GitHub Copilot CLI**

```bash
copilot plugin marketplace update creatio
copilot plugin update creatio-ai-app-development-toolkit@creatio
```

Cursor has no native update command either — update it with the manual updater below (use `--target cursor` to limit the run to Cursor).

### Update every agent in one shot

```bash
python installer/update.py
```

Each agent with a native update command is updated in place (its catalog is refreshed, then the plugin is updated). If an agent has no native update command, it is reinstalled from the latest release, which the updater downloads on demand — agents are otherwise updated from their own marketplace, so nothing is downloaded unless a reinstall is needed. Run it from a plain terminal after exiting any agent session — updating an agent rewrites the plugin directory the running session holds. Options:

- `--target {codex,claude,cursor,copilot}` — update only one agent.
- `--source <dir>` — reinstall from a local checkout/extract instead of downloading (used for agents without a native update command).
- `--silent` — suppress output and exit non-zero on failure.

A network or release-fetch failure exits non-zero without touching installed agents, so the main CAADT workflow keeps working on the previously installed version.

## Main Workflow

The normal user-facing flow is:

1. Developer describes the Creatio app or feature in natural language.
2. Agent summarizes what it understood and asks only the highest-priority business questions.
3. Agent drafts the BA-style Business Plan and Technical Implementation Handoff inline in the conversation.
4. Developer approves the Business Plan in natural language.
5. Agent collects runtime blockers, resolves the target environment, and implements through clio MCP.

Business discovery tracks whether checklist inputs are `confirmed` or `assumed`; assumptions must be visible in the approval context.

## Where Rules Live

Use the repository docs by responsibility:

- `AGENTS.md` defines repository policy for clio coupling, versioning, releases, and AI change attribution.
- The `creatio-app-orchestrator` skill (app-dev plugin) and its `references/orchestration-contract.md` define orchestration policy, approvals, support mode, and business invariants.
- The skill's `references/` folder holds the playbooks for environment setup, requirements gathering, and implementation, including the transient section-creation failure playbook. Its `references/business-checklist.md` defines the Business Plan checklist and `confirmed` / `assumed` source tracking.
- `get-guidance name=core-rules` provides platform rules, and `get-guidance name=routing` identifies the clio guidance for the current task.

Executable MCP contract is authoritative only in `clio MCP` through `get-tool-contract`.
Repository docs do not define clio tool parameter or response shapes.

## RCA Agent

The toolkit also carries the RCA agent, which investigates Creatio configuration incidents read-only and reports
the root cause with evidence and a recommendation. How to set it up and use it:
[RCA AI Agent for Creatio](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/blob/main/toolkit/mcp/rca/docs/README.md).

## More Documentation

- [Install guide](docs/install.md)
- [Release packaging](docs/release-structure.md)
- [Contributing guide](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

Support mode, troubleshooting reporting, runtime helper details, and contributor-facing workflow rules are intentionally not duplicated here. Use the source-of-truth documents above when working on those areas.
